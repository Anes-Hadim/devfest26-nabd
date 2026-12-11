"""Department storage: append-only event log + projections, in one SQLite file.

One deterministic function, `apply(event)`, is used both for local commands
and for events replicated from other departments. Same input -> same
decision everywhere, so every department converges to the same state.

Why SQLite: zero administration, a single file to back up, runs on the old
PCs hospitals actually have, and survives power cuts (WAL journal).
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
import threading
import time
from typing import Any

from nabd.shared.catalog import CATALOG, DEPARTMENTS, ESCROW, HOLD
from nabd.shared.util import canonical, sha256_hex

SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,      -- local order, used by peers as a cursor
  event_id TEXT UNIQUE NOT NULL,             -- global idempotency key
  hlc TEXT NOT NULL, type TEXT NOT NULL,
  origin_dept TEXT NOT NULL, rtype TEXT, rid TEXT,
  applied INTEGER NOT NULL DEFAULT 0,        -- 0 = parked (waiting for a dependency)
  park_reason TEXT,
  json TEXT NOT NULL, received_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS ev_res ON events(rtype, rid);
CREATE TABLE IF NOT EXISTS resources (
  rtype TEXT NOT NULL, rid TEXT NOT NULL, version INTEGER NOT NULL,
  owner TEXT NOT NULL, patient TEXT, status TEXT, data TEXT NOT NULL,
  updated_hlc TEXT NOT NULL, last_event TEXT NOT NULL,
  PRIMARY KEY (rtype, rid)
);
CREATE INDEX IF NOT EXISTS res_patient ON resources(patient);
CREATE TABLE IF NOT EXISTS pools (
  pool_id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, label TEXT,
  units TEXT NOT NULL,     -- {"bed-12": {"state": "free|occupied", "holder": null|"dept", "patient": null}}
  quantity INTEGER NOT NULL DEFAULT 0   -- counted stock still controlled by the owner
);
CREATE TABLE IF NOT EXISTS grants (
  grant_id TEXT PRIMARY KEY, pool_id TEXT NOT NULL, granter TEXT NOT NULL, holder TEXT NOT NULL,
  units TEXT NOT NULL, remaining INTEGER NOT NULL, status TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS peers (
  dept TEXT PRIMARY KEY, url TEXT NOT NULL, cursor INTEGER NOT NULL DEFAULT 0,
  last_ok REAL, last_error TEXT
);
CREATE TABLE IF NOT EXISTS audit (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, ts REAL NOT NULL, user_id TEXT, role TEXT,
  action TEXT NOT NULL, target TEXT, outcome TEXT NOT NULL, prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
"""


class Rejected(Exception):
    """Command is invalid (never valid, whatever arrives later)."""


class Missing(Exception):
    """A dependency has not replicated yet; retry later (park)."""


def _patient_of(resource: dict) -> str | None:
    if resource.get("resourceType") == "Patient":
        return resource.get("id")
    for key in ("subject", "patient", "for", "beneficiary"):
        ref = resource.get(key)
        if isinstance(ref, dict) and str(ref.get("reference", "")).startswith("Patient/"):
            return ref["reference"].split("/", 1)[1]
    for part in resource.get("participant") or []:  # Appointment
        ref = str((part.get("actor") or {}).get("reference", "")) if isinstance(part, dict) else ""
        if ref.startswith("Patient/"):
            return ref.split("/", 1)[1]
    return None


class _Rows(list):
    """A fully read result: safe to use after the lock is released."""

    def fetchone(self):
        return self[0] if self else None

    def fetchall(self):
        return list(self)


class _LockedDB:
    """One SQLite connection shared by FastAPI's worker threads and the gossip
    loop. sqlite3 objects are not safe to use from two threads at once (the
    symptoms were `InterfaceError: bad parameter or other API misuse` and 500s
    on reads under load), so every statement runs under the store's lock and
    its rows are read before the lock is released. Transactions already hold
    the same (re-entrant) lock around BEGIN ... COMMIT."""

    def __init__(self, conn: sqlite3.Connection, lock: threading.RLock):
        self._conn, self._lock = conn, lock

    def execute(self, sql: str, params=()):
        with self._lock:
            return _Rows(self._conn.execute(sql, params).fetchall())

    def executescript(self, script: str):
        with self._lock:
            return self._conn.executescript(script)


class Store:
    def __init__(self, path: str, department: str):
        self.department = department
        self.lock = threading.RLock()
        conn = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        conn.row_factory = sqlite3.Row
        self.db = _LockedDB(conn, self.lock)
        self.db.executescript(SCHEMA)

    # ------------------------------------------------------------------ log
    def has_event(self, event_id: str) -> bool:
        return self.db.execute("SELECT 1 FROM events WHERE event_id=?", (event_id,)).fetchone() is not None

    def is_empty(self) -> bool:
        """True for a brand-new or destroyed-and-reinstalled department."""
        return self.db.execute("SELECT 1 FROM events LIMIT 1").fetchone() is None

    def event_count(self) -> int:
        return self.db.execute("SELECT COUNT(*) FROM events").fetchone()[0]

    def fingerprint(self) -> str:
        """Short hash of the set of event ids this department holds.

        Two departments with the same fingerprint hold exactly the same events,
        whatever order they received them in. Used to prove that a rebuilt
        department recovered everything, and that peers agree after an outage.
        """
        h = hashlib.sha256()
        for (eid,) in self.db.execute("SELECT event_id FROM events ORDER BY event_id"):
            h.update(eid.encode() + b"\n")
        return h.hexdigest()[:16]

    def last_hlc(self) -> str | None:
        r = self.db.execute("SELECT MAX(hlc) AS h FROM events").fetchone()
        return r["h"] if r else None

    def events_after(self, seq: int, limit: int = 500) -> list[dict]:
        rows = self.db.execute("SELECT seq, json FROM events WHERE seq>? ORDER BY seq LIMIT ?", (seq, limit))
        return [{"seq": r["seq"], "event": json.loads(r["json"])} for r in rows]

    def commit_local(self, event: dict) -> None:
        """Validate + apply + log a locally created event, atomically. Raises Rejected."""
        with self.lock:
            self.db.execute("BEGIN IMMEDIATE")
            try:
                self._apply(event)
                self._log(event, applied=True, reason=None)
                self.db.execute("COMMIT")
            except Missing as e:  # locally, a missing dependency is a user error
                self.db.execute("ROLLBACK")
                raise Rejected(str(e)) from e
            except Exception:
                self.db.execute("ROLLBACK")
                raise

    def ingest(self, event: dict) -> str:
        """Store a replicated event; apply it if its dependencies are here, else park it."""
        with self.lock:
            if self.has_event(event["event_id"]):
                return "duplicate"
            self.db.execute("BEGIN IMMEDIATE")
            try:
                self._apply(event)
                self._log(event, applied=True, reason=None)
                self.db.execute("COMMIT")
                return "applied"
            except (Missing, Rejected) as e:
                self.db.execute("ROLLBACK")
                self.db.execute("BEGIN IMMEDIATE")
                self._log(event, applied=False, reason=f"{type(e).__name__}: {e}")
                self.db.execute("COMMIT")
                return "parked"

    def retry_parked(self) -> int:
        """Re-apply parked events in HLC order until no more progress."""
        progressed_total = 0
        while True:
            progressed = 0
            with self.lock:
                rows = self.db.execute("SELECT seq, json FROM events WHERE applied=0 ORDER BY hlc").fetchall()
                for r in rows:
                    event = json.loads(r["json"])
                    self.db.execute("BEGIN IMMEDIATE")
                    try:
                        self._apply(event)
                        self.db.execute("UPDATE events SET applied=1, park_reason=NULL WHERE seq=?", (r["seq"],))
                        self.db.execute("COMMIT")
                        progressed += 1
                    except (Missing, Rejected) as e:
                        self.db.execute("ROLLBACK")
                        self.db.execute("UPDATE events SET park_reason=? WHERE seq=?",
                                        (f"{type(e).__name__}: {e}", r["seq"]))
            progressed_total += progressed
            if not progressed:
                return progressed_total

    def parked(self) -> list[dict]:
        rows = self.db.execute("SELECT event_id, type, origin_dept, park_reason FROM events WHERE applied=0")
        return [dict(r) for r in rows]

    def _log(self, event: dict, applied: bool, reason: str | None) -> None:
        res = event.get("resource") or {}
        self.db.execute(
            "INSERT INTO events(event_id,hlc,type,origin_dept,rtype,rid,applied,park_reason,json,received_at)"
            " VALUES (?,?,?,?,?,?,?,?,?,?)",
            (event["event_id"], event["hlc"], event["type"], event["origin"]["department"],
             res.get("resourceType"), res.get("id"), int(applied), reason, json.dumps(event), time.time()))

    # ------------------------------------------------------------ projection
    def _apply(self, ev: dict) -> None:
        spec = CATALOG.get(ev["type"])
        if not spec:
            raise Rejected(f"unknown event type {ev['type']}")
        origin = ev["origin"]["department"]
        if spec.safety == ESCROW or ev["type"] == "pool.defined":
            _escrow_apply(self, ev, origin)
        if spec.resource.startswith("nabd:"):
            return  # pools/grants live in their own tables
        res = ev["resource"]
        rtype, rid = res["resourceType"], res["id"]
        cur = self.db.execute("SELECT * FROM resources WHERE rtype=? AND rid=?", (rtype, rid)).fetchone()
        if spec.op == "create":
            if cur:
                raise Rejected(f"{rtype}/{rid} already exists")
            self._put(rtype, rid, 1, origin, res, ev)
            return
        # ---- update
        if not cur:
            raise Missing(f"{rtype}/{rid} not replicated yet")
        if ev["type"] == "encounter.discharged" and (ev.get("body") or {}).get("unit"):
            # compound command: the bed is freed in the same transaction as the discharge
            _escrow_apply(self, {**ev, "type": "bed.released"}, origin)
        bypass_owner = spec.safety == HOLD and ev["type"] == "hold.resolved"
        if not bypass_owner and cur["owner"] != origin:
            # Could be a transfer we have not seen yet -> Missing, not Rejected.
            raise Missing(f"{rtype}/{rid} is owned by {cur['owner']}, not {origin}")
        if str(ev.get("base_version")) != str(cur["version"]):
            if int(ev.get("base_version") or 0) > cur["version"]:
                raise Missing(f"{rtype}/{rid} base v{ev.get('base_version')} not here yet (have v{cur['version']})")
            raise Rejected(f"stale update: based on v{ev.get('base_version')}, current is v{cur['version']}")
        data = json.loads(cur["data"])
        data.update({k: v for k, v in res.items() if k not in ("id", "resourceType", "meta")})
        owner = cur["owner"]
        if spec.transfers:
            to = ev["body"].get("to_department")
            if to not in DEPARTMENTS:
                raise Rejected(f"unknown department {to}")
            owner = to
        self._put(rtype, rid, cur["version"] + 1, owner, data, ev)
        note = (ev.get("body") or {}).get("handover_note")
        if ev["type"] == "encounter.transferred" and note:
            # the handover note travels with the ownership change (same transaction, deterministic id)
            self._put("Communication", f"{rid}-handover-v{cur['version'] + 1}", 1, origin, {
                "status": "completed", "category": [{"text": "handover"}], "subject": data.get("subject"),
                "encounter": {"reference": f"Encounter/{rid}"}, "recipient": [{"display": owner}],
                "payload": [{"contentString": str(note)}]}, ev)

    def _put(self, rtype, rid, version, owner, data, ev):
        data = dict(data)
        data["resourceType"], data["id"] = rtype, rid
        data["meta"] = {
            "versionId": str(version), "lastUpdated": ev["hlc"],
            "source": f"{ev['origin']['hospital']}/{ev['origin']['department']}",
            "tag": [{"system": "urn:nabd:author", "code": ev["author"]["user_id"]},
                    {"system": "urn:nabd:event", "code": ev["event_id"]}],
        }
        status = data.get("status")
        self.db.execute(
            "INSERT INTO resources(rtype,rid,version,owner,patient,status,data,updated_hlc,last_event)"
            " VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(rtype,rid) DO UPDATE SET version=excluded.version,"
            " owner=excluded.owner, patient=excluded.patient, status=excluded.status, data=excluded.data,"
            " updated_hlc=excluded.updated_hlc, last_event=excluded.last_event",
            (rtype, rid, version, owner, _patient_of(data), status, json.dumps(data), ev["hlc"], ev["event_id"]))

    # ----------------------------------------------------------------- reads
    def get(self, rtype: str, rid: str) -> dict | None:
        r = self.db.execute("SELECT * FROM resources WHERE rtype=? AND rid=?", (rtype, rid)).fetchone()
        return dict(r) if r else None

    def search(self, rtype: str, patient: str | None = None, status: str | None = None) -> list[dict]:
        q, args = "SELECT * FROM resources WHERE rtype=?", [rtype]
        if patient:
            q += " AND patient=?"; args.append(patient)
        if status:
            q += " AND status=?"; args.append(status)
        return [dict(r) for r in self.db.execute(q + " ORDER BY updated_hlc", args)]

    def history(self, rtype: str, rid: str) -> list[dict]:
        rows = self.db.execute("SELECT json, applied FROM events WHERE rtype=? AND rid=? ORDER BY hlc", (rtype, rid))
        return [json.loads(r["json"]) | {"_applied": bool(r["applied"])} for r in rows]

    def pools(self) -> list[dict]:
        out = []
        for r in self.db.execute("SELECT * FROM pools"):
            d = dict(r); d["units"] = json.loads(d["units"]); out.append(d)
        return out

    def grants(self) -> list[dict]:
        out = []
        for r in self.db.execute("SELECT * FROM grants"):
            d = dict(r); d["units"] = json.loads(d["units"]); out.append(d)
        return out

    # ----------------------------------------------------------------- peers
    def set_peers(self, peers: dict[str, str]) -> None:
        with self.lock:
            for dept, url in peers.items():
                self.db.execute("INSERT INTO peers(dept,url) VALUES(?,?) ON CONFLICT(dept) DO UPDATE SET url=excluded.url",
                                (dept, url))

    def peers(self) -> list[dict]:
        return [dict(r) for r in self.db.execute("SELECT * FROM peers")]

    def peer_update(self, dept: str, cursor: int | None = None, ok: bool = True, error: str | None = None):
        with self.lock:
            if ok:
                self.db.execute("UPDATE peers SET cursor=COALESCE(?,cursor), last_ok=?, last_error=NULL WHERE dept=?",
                                (cursor, time.time(), dept))
            else:
                self.db.execute("UPDATE peers SET last_error=? WHERE dept=?", (error, dept))

    # ----------------------------------------------------------------- audit
    def audit(self, user: dict | None, action: str, target: str, outcome: str) -> None:
        """Hash-chained audit log: editing or deleting a past row breaks the chain."""
        with self.lock:
            prev = self.db.execute("SELECT hash FROM audit ORDER BY seq DESC LIMIT 1").fetchone()
            prev_hash = prev["hash"] if prev else "0" * 64
            row = {"ts": time.time(), "user_id": (user or {}).get("user_id"), "role": (user or {}).get("role"),
                   "action": action, "target": target, "outcome": outcome}
            h = sha256_hex(prev_hash.encode() + canonical(row))
            self.db.execute("INSERT INTO audit(ts,user_id,role,action,target,outcome,prev_hash,hash)"
                            " VALUES(?,?,?,?,?,?,?,?)",
                            (row["ts"], row["user_id"], row["role"], action, target, outcome, prev_hash, h))

    def audit_rows(self, limit: int = 200) -> list[dict]:
        return [dict(r) for r in self.db.execute("SELECT * FROM audit ORDER BY seq DESC LIMIT ?", (limit,))]

    def audit_verify(self) -> dict:
        prev_hash, n = "0" * 64, 0
        for r in self.db.execute("SELECT * FROM audit ORDER BY seq"):
            row = {"ts": r["ts"], "user_id": r["user_id"], "role": r["role"], "action": r["action"],
                   "target": r["target"], "outcome": r["outcome"]}
            if r["prev_hash"] != prev_hash or sha256_hex(prev_hash.encode() + canonical(row)) != r["hash"]:
                return {"ok": False, "broken_at": r["seq"], "checked": n}
            prev_hash, n = r["hash"], n + 1
        return {"ok": True, "checked": n, "head": prev_hash}


# ---------------------------------------------------------------- escrow logic
def _escrow_apply(store: Store, ev: dict, origin: str) -> None:
    """Beds, OR slots and stock. Invariant: every unit/quantity is controlled by
    exactly one department at a time (the pool owner, or the holder of a
    grant). Only the controller may spend it, so offline decisions taken in
    different departments can never collide."""
    t, b, db = ev["type"], ev.get("body") or {}, store.db

    def pool(pid):
        r = db.execute("SELECT * FROM pools WHERE pool_id=?", (pid,)).fetchone()
        if not r:
            raise Missing(f"pool {pid} not replicated yet")
        d = dict(r); d["units"] = json.loads(d["units"]); return d

    def save(p):
        db.execute("UPDATE pools SET units=?, quantity=? WHERE pool_id=?", (json.dumps(p["units"]), p["quantity"], p["pool_id"]))

    def controls(p, unit):
        u = p["units"].get(unit)
        if u is None:
            raise Rejected(f"unknown unit {unit} in {p['pool_id']}")
        holder = u.get("holder")
        return u, (holder == origin) or (holder is None and p["owner"] == origin)

    if t == "pool.defined":
        r = ev["resource"]
        if db.execute("SELECT 1 FROM pools WHERE pool_id=?", (r["id"],)).fetchone():
            raise Rejected("pool exists")
        units = {u: {"state": "free", "holder": None, "patient": None} for u in r.get("units", [])}
        db.execute("INSERT INTO pools(pool_id,owner,kind,label,units,quantity) VALUES(?,?,?,?,?,?)",
                   (r["id"], origin, r.get("kind", "units"), r.get("label"), json.dumps(units), int(r.get("quantity", 0))))
    elif t == "stock.received":
        p = pool(b["pool_id"])
        if p["owner"] != origin:
            raise Rejected("only the pool owner receives stock")
        p["quantity"] += int(b["quantity"]); save(p)
    elif t == "escrow.granted":
        p = pool(b["pool_id"])
        if p["owner"] != origin:
            raise Rejected("only the pool owner can grant")
        units, qty = b.get("units", []), int(b.get("quantity", 0))
        for unit in units:
            u, ok = controls(p, unit)
            if not ok or u["holder"] is not None or u["state"] != "free":
                raise Rejected(f"{unit} is not free to grant")
            u["holder"] = b["holder"]
        if qty > p["quantity"]:
            raise Rejected(f"only {p['quantity']} left to grant")
        p["quantity"] -= qty; save(p)
        db.execute("INSERT INTO grants VALUES(?,?,?,?,?,?,?)",
                   (ev["resource"]["id"], p["pool_id"], origin, b["holder"], json.dumps(units), qty, "active"))
    elif t == "escrow.returned":
        g = db.execute("SELECT * FROM grants WHERE grant_id=?", (b["grant_id"],)).fetchone()
        if not g:
            raise Missing("grant not replicated yet")
        if g["holder"] != origin or g["status"] != "active":
            raise Rejected("only the active holder can return a grant")
        p = pool(g["pool_id"])
        for unit in json.loads(g["units"]):
            if p["units"][unit]["holder"] == origin and p["units"][unit]["state"] == "free":
                p["units"][unit]["holder"] = None
        p["quantity"] += g["remaining"]; save(p)
        db.execute("UPDATE grants SET status='returned', remaining=0 WHERE grant_id=?", (b["grant_id"],))
    elif t in ("bed.assigned", "surgery.scheduled"):
        p = pool(b["pool_id"])
        u, ok = controls(p, b["unit"])
        if not ok:
            raise Rejected(f"{b['unit']} is controlled by {u['holder'] or p['owner']}, not {origin}")
        if u["state"] != "free":
            raise Rejected(f"{b['unit']} is already occupied")
        u["state"], u["patient"] = "occupied", b.get("patient_id"); save(p)
    elif t == "bed.released":
        p = pool(b["pool_id"])
        u = p["units"].get(b["unit"])
        if u is None or u["state"] != "occupied":
            raise Rejected("bed is not occupied")
        if origin not in (u["holder"], p["owner"]):
            raise Missing(f"{origin} does not control {b['unit']} (yet)")
        u["state"], u["patient"], u["holder"] = "free", None, None; save(p)
    elif t in ("medication.dispensed", "blood.issued"):
        p = pool(b["pool_id"])
        if p["owner"] != origin:
            raise Rejected(f"only {p['owner']} issues from its own stock")
        if int(b["quantity"]) > p["quantity"]:
            raise Rejected(f"stock too low ({p['quantity']} left)")
        p["quantity"] -= int(b["quantity"]); save(p)
    elif t == "medication.administered":
        g = db.execute("SELECT * FROM grants WHERE grant_id=?", (b["grant_id"],)).fetchone()
        if not g:
            raise Missing("grant not replicated yet")
        if g["holder"] != origin or g["status"] != "active":
            raise Rejected("this ward does not hold that stock")
        if int(b["quantity"]) > g["remaining"]:
            raise Rejected(f"ward stock too low ({g['remaining']} left) - request a new grant")
        db.execute("UPDATE grants SET remaining=remaining-? WHERE grant_id=?", (int(b["quantity"]), b["grant_id"]))
