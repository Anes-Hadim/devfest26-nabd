"""Hospital peer gateway: the only component that talks to other hospitals.

Responsibilities
  * publish: encrypt a document, store the ciphertext on every hospital,
    split its key t-of-n (one sealed share per hospital), then commit the
    record's metadata to the Raft index.
  * access: commit an access request (= the audit entry) FIRST; share holders
    only release their share after seeing that committed, granted decision.
    No audit entry, no key: "the audit is the key".
  * outbox: anything needing peer agreement while the hospital is isolated is
    queued durably and retried with the same ids (no duplicates on reconnect).
  * bridge: picks up held `referral.requested` tasks from the hospital's
    departments and publishes them (the seam between the two teams).
"""
from __future__ import annotations

import base64
import json
import os
import sqlite3
import threading
import time
from typing import Any

import httpx

from nabd.gateway import crypto
from nabd.gateway.ledger import IndexLedger, NoQuorum
from nabd.gateway.state import PHYSICIAN_ROLES, IndexState
from nabd.shared.organisation import DEFAULT, Organisation
from nabd.shared.hlc import HLC
from nabd.shared.util import canonical, new_id, sha256_hex

SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS blobs (blob_id TEXT PRIMARY KEY, data BLOB NOT NULL, from_org TEXT, stored_at REAL);
CREATE TABLE IF NOT EXISTS shares (record_id TEXT, version INTEGER, sealed TEXT NOT NULL, from_org TEXT,
                                   PRIMARY KEY (record_id, version));
CREATE TABLE IF NOT EXISTS outbox (job_id TEXT PRIMARY KEY, kind TEXT NOT NULL, payload TEXT NOT NULL,
                                   status TEXT NOT NULL, attempts INTEGER DEFAULT 0, last_error TEXT,
                                   created REAL, updated REAL, result TEXT);
CREATE TABLE IF NOT EXISTS gpid_map (local_patient TEXT PRIMARY KEY, gpid TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bridge (dept TEXT PRIMARY KEY, cursor INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS bridged_tasks (task_id TEXT PRIMARY KEY, job_id TEXT);
CREATE TABLE IF NOT EXISTS accepted (record_id TEXT PRIMARY KEY, local_patient TEXT, encounter_id TEXT,
                                     accepted_by TEXT, accepted_at REAL);
"""


class OfflineLedger:
    """Stand-in while the hospital is cut off: last known index, read-only."""

    def __init__(self, state: IndexState):
        self.state = state

    def propose(self, entry, timeout=0):
        raise NoQuorum("hospital isolated from peers")

    def has_quorum(self):
        return False

    def raft_status(self):
        return {"leader": None, "state": "isolated", "note": "index is a read-only copy, may be stale"}

    def destroy(self):
        pass


class Gateway:
    def __init__(self, org: str, genesis: dict, keys: dict, data_dir: str, topology: dict | None,
                 users: dict, start_raft: bool = True):
        self.org, self.genesis, self.keys, self.users = org, genesis, keys, users
        self.auth = None  # set by load_gateway: offline login, signed sessions
        self.me = genesis["members"][org]
        self.topology = topology or {}
        # this hospital's own rules on who may read what (the same file its department PCs read)
        self.organisation = (Organisation(list(self.topology["departments"]), self.topology.get("organisation"))
                             if self.topology.get("departments") else DEFAULT)
        os.makedirs(data_dir, exist_ok=True)
        self.db = sqlite3.connect(os.path.join(data_dir, "gateway.sqlite"), check_same_thread=False,
                                  isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.executescript(SCHEMA)
        self.lock = threading.RLock()
        self.hlc = HLC(f"{org}/gateway")
        self.http = httpx.Client(timeout=3.0)
        self.stop = threading.Event()
        voters = [o for o, m in genesis["members"].items() if m.get("voting")]
        self.ledger = None
        self.isolated = False
        self._raft_args = (self.me["raft"], [genesis["members"][o]["raft"] for o in voters if o != org],
                           genesis, os.path.join(data_dir, "raft"))
        if start_raft:
            self.ledger = IndexLedger(*self._raft_args)

    # ------------------------------------------------ simulated WAN cut
    def set_isolated(self, on: bool) -> None:
        """Demo/ops switch: cut this hospital from every peer, keep working locally.
        The ledger keeps a frozen, read-only copy of the index (labelled stale);
        everything needing agreement goes to the outbox. On reconnect Raft
        catches up from its journal and the outbox drains with the same ids."""
        with self.lock:
            if on and not self.isolated:
                frozen = self.ledger.state
                self.ledger.destroy()
                self.ledger = OfflineLedger(frozen)
            elif not on and self.isolated:
                self.ledger = IndexLedger(*self._raft_args)
            self.isolated = on

    # ------------------------------------------------------------ basics
    @property
    def state(self) -> IndexState:
        return self.ledger.state

    def member(self, org: str) -> dict:
        return self.state.members[org]

    def signed_entry(self, kind: str, body: dict, author: dict, entry_id: str | None = None) -> dict:
        entry = {"entry_id": entry_id or new_id(f"{self.org}-ent"), "kind": kind, "org": self.org,
                 "author": author, "ts": self.hlc.now(), "body": body}
        entry["sig"] = crypto.sign(self.keys["sign_priv"], IndexState.signing_bytes(entry))
        return entry

    def _headers(self, method: str, path: str, body: bytes = b"") -> dict:
        ts = str(int(time.time()))
        msg = f"{method}\n{path}\n{ts}\n{sha256_hex(body)}".encode()
        return {"X-Nabd-Org": self.org, "X-Nabd-Ts": ts, "X-Nabd-Sig": crypto.sign(self.keys["sign_priv"], msg),
                "Content-Type": "application/json"}

    def verify_peer(self, method: str, path: str, body: bytes, headers) -> str:
        org, ts, sig = headers.get("x-nabd-org"), headers.get("x-nabd-ts", "0"), headers.get("x-nabd-sig", "")
        m = self.state.members.get(org or "")
        if not m or m["status"] != "active":
            raise PermissionError("unknown peer")
        if abs(time.time() - int(ts)) > 600:
            raise PermissionError("request too old")
        if not crypto.verify(m["sign_pub"], f"{method}\n{path}\n{ts}\n{sha256_hex(body)}".encode(), sig):
            raise PermissionError("bad signature")
        return org

    def _peer_call(self, org: str, method: str, path: str, payload: dict | None = None) -> dict:
        if self.isolated:
            raise ConnectionError("isolated")
        body = json.dumps(payload).encode() if payload is not None else b""
        url = self.member(org)["http"] + path
        r = self.http.request(method, url, content=body or None, headers=self._headers(method, path, body))
        r.raise_for_status()
        return r.json()

    # ----------------------------------------------------------- propose
    def propose(self, kind: str, body: dict, author: dict, queue_if_offline: bool = True,
                entry_id: str | None = None) -> dict:
        entry = self.signed_entry(kind, body, author, entry_id)
        try:
            return self.ledger.propose(entry)
        except NoQuorum as e:
            if not queue_if_offline:
                raise
            self._enqueue("entry", {"entry": entry}, job_id=entry["entry_id"])
            return {"status": "queued", "reason": f"no quorum ({e}); will retry", "entry_id": entry["entry_id"]}

    def _enqueue(self, kind: str, payload: dict, job_id: str | None = None) -> str:
        job_id = job_id or new_id(f"{self.org}-job")
        with self.lock:
            self.db.execute("INSERT OR IGNORE INTO outbox(job_id,kind,payload,status,created,updated)"
                            " VALUES(?,?,?,?,?,?)", (job_id, kind, json.dumps(payload), "pending",
                                                     time.time(), time.time()))
        return job_id

    # ----------------------------------------------------------- publish
    def publish(self, document: dict, gpid: str, policy: dict, author: dict, summary: str = "",
                record_id: str | None = None, task: dict | None = None, parent_version: int | None = None) -> dict:
        """Prepare everything once (so retries resend identical bytes), then try now."""
        record_id = record_id or new_id(f"{self.org}-rec")
        rec = self.state.records.get(record_id)
        # Shares are stored by (record_id, version) and cannot be overwritten.
        # An offline branch may already occupy the number after the current one.
        version = 1
        if rec:
            version = max([int(v) for v in rec["versions"]] + [c["version"] for c in rec["candidates"]]) + 1
            if parent_version is None:
                parent_version = rec["current"]
        plaintext = canonical(document)
        aad = f"{record_id}|{version}".encode()
        key, blob = crypto.encrypt_document(plaintext, aad)
        holders = self.state.voters()
        t = len(holders) // 2 + 1
        shares = crypto.split_secret(key, len(holders), t)
        sealed = {h: crypto.seal(self.member(h)["box_pub"], json.dumps({"x": x, "y": str(y)}).encode())
                  for h, (x, y) in zip(holders, shares)}
        job = {"record_id": record_id, "version": version, "parent_version": parent_version,
               "gpid": gpid, "policy": policy, "author": author, "summary": summary,
               "resource_type": document.get("resourceType"), "content_hash": sha256_hex(plaintext),
               "blob_id": sha256_hex(blob), "blob": base64.b64encode(blob).decode(), "sealed": sealed,
               "threshold": t, "entry_id": new_id(f"{self.org}-ent"), "task": task}
        job_id = self._enqueue("publish", job)
        return self._run_publish(job_id, job)

    def _run_publish(self, job_id: str, job: dict) -> dict:
        acked = []
        for holder, sealed in job["sealed"].items():
            try:
                if holder == self.org:
                    self.store_blob(job["blob_id"], base64.b64decode(job["blob"]), self.org)
                    self.store_share(job["record_id"], job["version"], sealed, self.org)
                else:
                    self._peer_call(holder, "POST", "/peer/blobs", {"blob_id": job["blob_id"], "data": job["blob"]})
                    self._peer_call(holder, "POST", "/peer/shares", {"record_id": job["record_id"],
                                                                     "version": job["version"], "sealed": sealed})
                acked.append(holder)
            except Exception:
                continue
        if len(acked) < job["threshold"]:
            return self._job_failed(job_id, f"only {len(acked)} of {job['threshold']} share holders reachable")
        body = {k: job[k] for k in ("record_id", "version", "parent_version", "gpid", "policy", "summary",
                                     "resource_type", "content_hash", "blob_id", "threshold")}
        body["share_holders"] = acked
        try:
            result = self.ledger.propose(self.signed_entry("record.put", body, job["author"], job["entry_id"]))
        except NoQuorum as e:
            return self._job_failed(job_id, f"no quorum: {e}")
        self._job_done(job_id, result)
        if job.get("task") and result["status"] in ("accepted", "disputed"):
            self._resolve_task(job["task"], job["record_id"], result)
        return dict(result, record_id=job["record_id"], version=job["version"], job_id=job_id)

    def _job_failed(self, job_id: str, err: str) -> dict:
        with self.lock:
            self.db.execute("UPDATE outbox SET attempts=attempts+1, last_error=?, updated=? WHERE job_id=?",
                            (err, time.time(), job_id))
        return {"status": "queued", "reason": err, "job_id": job_id}

    def _job_done(self, job_id: str, result: dict) -> None:
        with self.lock:   # key material is dropped from the outbox once committed
            self.db.execute("UPDATE outbox SET status='done', payload='{}', result=?, updated=? WHERE job_id=?",
                            (json.dumps(result), time.time(), job_id))

    def retry_outbox(self) -> int:
        done = 0
        rows = self.db.execute("SELECT * FROM outbox WHERE status='pending' ORDER BY created").fetchall()
        for row in rows:
            payload = json.loads(row["payload"])
            if row["kind"] == "publish":
                r = self._run_publish(row["job_id"], payload)
            else:
                try:
                    r = self.ledger.propose(payload["entry"])   # same entry_id -> idempotent
                    self._job_done(row["job_id"], r)
                except NoQuorum as e:
                    r = self._job_failed(row["job_id"], str(e))
            done += r.get("status") != "queued"
        return done

    def outbox(self) -> list[dict]:
        return [{k: r[k] for k in ("job_id", "kind", "status", "attempts", "last_error", "created", "updated")}
                | {"result": json.loads(r["result"]) if r["result"] else None}
                for r in self.db.execute("SELECT * FROM outbox ORDER BY created DESC LIMIT 100")]

    # -------------------------------------------------------- blob/share
    def store_blob(self, blob_id: str, data: bytes, from_org: str) -> None:
        if sha256_hex(data) != blob_id:
            raise ValueError("blob id does not match content")
        with self.lock:
            self.db.execute("INSERT OR IGNORE INTO blobs VALUES(?,?,?,?)", (blob_id, data, from_org, time.time()))

    def get_blob(self, blob_id: str) -> bytes | None:
        r = self.db.execute("SELECT data FROM blobs WHERE blob_id=?", (blob_id,)).fetchone()
        return r["data"] if r else None

    def store_share(self, record_id: str, version: int, sealed: dict, from_org: str) -> None:
        with self.lock:   # first write wins: a share can never be swapped afterwards
            self.db.execute("INSERT OR IGNORE INTO shares VALUES(?,?,?,?)",
                            (record_id, int(version), json.dumps(sealed), from_org))

    def _my_share(self, record_id: str, version: int) -> dict | None:
        r = self.db.execute("SELECT sealed FROM shares WHERE record_id=? AND version=?",
                            (record_id, int(version))).fetchone()
        if not r:
            return None
        return json.loads(crypto.open_sealed(self.keys["box_priv"], json.loads(r["sealed"])))

    def release_share(self, requester: str, record_id: str, version: int, request_id: str) -> dict:
        """Called by another hospital. Releases our share only for a committed, granted decision."""
        deadline = time.time() + 4
        while request_id not in self.state.decisions and time.time() < deadline:
            time.sleep(0.1)   # we may lag the leader by a few ms
        d = self.state.decisions.get(request_id)
        if not d:
            raise PermissionError("no committed access decision")
        if not d["granted"] or d["org"] != requester or d["record_id"] != record_id or d["version"] != int(version):
            raise PermissionError(f"access not granted: {d.get('reason')}")
        share = self._my_share(record_id, version)
        if not share:
            raise LookupError("we do not hold a share for this record")
        return crypto.seal(self.member(requester)["box_pub"], json.dumps(share).encode())

    # ------------------------------------------------------------ access
    def access(self, record_id: str, purpose: str, user: dict) -> dict:
        request_id = new_id(f"{self.org}-req")
        author = {"user_id": user["user_id"], "role": user["role"]}
        t0 = time.time()
        # 1. The audit entry comes first and must be committed (no queueing: we
        #    never release clinical data on an unconfirmed authorization).
        result = self.propose("access.request", {"request_id": request_id, "record_id": record_id,
                                                 "purpose": purpose}, author, queue_if_offline=False)
        if result["status"] != "granted":
            return {"granted": False, "reason": result.get("reason"), "audit_height": result.get("height")}
        rec = self.state.records[record_id]
        version = result["version"]
        meta = rec["versions"][str(version)]
        # 2. Collect t shares from any holders that are up.
        shares, sources = [], []
        for holder in meta["share_holders"]:
            if len(shares) >= meta["threshold"]:
                break
            try:
                if holder == self.org:
                    s = self._my_share(record_id, version)
                else:
                    path = f"/peer/shares/{record_id}/{version}?request_id={request_id}"
                    sealed = self._peer_call(holder, "GET", path)
                    s = json.loads(crypto.open_sealed(self.keys["box_priv"], sealed))
                if s:
                    shares.append((int(s["x"]), int(s["y"])))
                    sources.append(holder)
            except Exception:
                continue
        if len(shares) < meta["threshold"]:
            return {"granted": True, "readable": False,
                    "reason": f"only {len(shares)} of {meta['threshold']} key shares reachable", "from": sources}
        key = crypto.combine_shares(shares)
        # 3. Ciphertext from anywhere (it is useless without the key).
        blob = self.get_blob(meta["blob_id"])
        if blob is None:
            for holder in meta["share_holders"]:
                try:
                    blob = base64.b64decode(self._peer_call(holder, "GET", f"/peer/blobs/{meta['blob_id']}")["data"])
                    self.store_blob(meta["blob_id"], blob, holder)
                    break
                except Exception:
                    continue
        if blob is None:
            return {"granted": True, "readable": False, "reason": "ciphertext unreachable"}
        plaintext = crypto.decrypt_document(key, blob, f"{record_id}|{version}".encode())
        if sha256_hex(plaintext) != meta["content_hash"]:
            return {"granted": True, "readable": False, "reason": "content hash mismatch (tampering?)"}
        # Minimum necessary: the grant is per record, but each reader only sees
        # the resource types their role may read (an admission officer gets the
        # demographics and the referral, not the troponin value).
        doc = json.loads(plaintext)
        withheld = []
        if doc.get("resourceType") == "Bundle" and user["role"] != "gateway":
            kept = []
            for e in doc.get("entry", []):
                rt = e.get("resource", {}).get("resourceType")
                if self.organisation.can_read(user["role"], rt):
                    kept.append(e)
                else:
                    withheld.append(rt)
            doc = dict(doc, entry=kept)
        return {"granted": True, "readable": True, "document": doc, "withheld_for_role": sorted(set(withheld)),
                "provenance": {"record_id": record_id, "version": version, "origin": rec["owner"],
                               "author": meta["author"], "published_at": meta["ts"], "content_hash": meta["content_hash"]},
                "key_shares_from": sources, "audit_height": result["height"],
                "break_glass": self.state.decisions[request_id].get("break_glass", False),
                "elapsed_ms": int((time.time() - t0) * 1000)}

    # ------------------------------------------- secondary participants
    def check_learner_entry(self, entry: dict) -> dict:
        """Gate for entries signed by a clinic / lab / pharmacy (non-voting).
        Checked here, before consensus, so unsigned junk never reaches the log;
        every hospital re-checks the same signature when it applies the entry."""
        m = self.state.members.get(entry.get("org", ""))
        if not m or m.get("voting"):
            raise PermissionError("not a secondary participant of this network")
        if m["status"] != "active":
            raise PermissionError(f"{entry['org']} is not enrolled yet (status: {m['status']})")
        if not crypto.verify(m["sign_pub"], IndexState.signing_bytes(entry), entry.get("sig", "")):
            raise PermissionError("bad signature")
        if entry.get("kind") not in ("access.request", "record.put", "identity.link"):
            raise PermissionError(f"secondary participants may not propose {entry.get('kind')}")
        return m

    def learner_access(self, entry: dict) -> dict:
        """A secondary participant asks to read a record. The decision is made by
        the shared index exactly as for hospitals; if granted we return only what
        it needs to fetch the key shares and ciphertext from the hospitals."""
        self.check_learner_entry(entry)
        if entry["kind"] != "access.request":
            raise PermissionError("expected access.request")
        result = self.ledger.propose(entry)
        out = {"granted": result["status"] == "granted", "reason": result.get("reason"),
               "audit_height": result.get("height")}
        if out["granted"]:
            rec = self.state.records[entry["body"]["record_id"]]
            meta = rec["versions"][str(result["version"])]
            out.update(version=result["version"], origin=rec["owner"], share_holders=meta["share_holders"],
                       threshold=meta["threshold"], blob_id=meta["blob_id"], content_hash=meta["content_hash"],
                       holders_http={h: self.member(h)["http"] for h in meta["share_holders"]})
        return out

    # --------------------------------------------- receiving a referral
    def accept_referral(self, record_id: str, user: dict, bearer: str) -> dict:
        """Admissions desk of the RECEIVING hospital accepts an incoming referral:
        read it (audited, key shares), then create the patient and a planned
        encounter in our own admission department, acting as that officer.
        Idempotent: accepting twice returns the same local ids."""
        row = self.db.execute("SELECT * FROM accepted WHERE record_id=?", (record_id,)).fetchone()
        if row and row["encounter_id"]:
            return {"status": "already accepted", "record_id": record_id, "local_patient": row["local_patient"],
                    "encounter": row["encounter_id"]}
        dept = self.topology.get("departments", {}).get("admission")
        if not dept:
            raise LookupError("this site has no admission department")
        r = self.access(record_id, "referral", user)
        if not r.get("readable"):
            return {"status": "not readable", "reason": r.get("reason"), "audit_height": r.get("audit_height")}
        entries = [e["resource"] for e in r["document"]["entry"]]
        patient = next(e for e in entries if e["resourceType"] == "Patient")
        task = next((e for e in entries if e["resourceType"] == "Task"), {})
        gpid = self.state.records[record_id]["gpid"]
        auth = {"Authorization": f"Bearer {bearer}"}
        origin = r["provenance"]["origin"]

        local_patient = row["local_patient"] if row else None
        if not local_patient:   # already known here (same global patient)? reuse, never duplicate
            known = self.db.execute("SELECT local_patient FROM gpid_map WHERE gpid=?", (gpid,)).fetchone()
            local_patient = known["local_patient"] if known else None
        if not local_patient:
            res = {k: patient[k] for k in ("name", "gender", "birthDate") if patient.get(k)}
            res["identifier"] = list(patient.get("identifier", [])) + [{"system": "urn:nabd:gpid", "value": gpid}]
            p = self.http.post(f"{dept}/commands", headers=auth, json={
                "type": "patient.registered", "command_id": f"accept-pat-{record_id}", "resource": res})
            p.raise_for_status()
            local_patient = p.json()["resource"]["id"]
            with self.lock:
                self.db.execute("INSERT OR REPLACE INTO gpid_map VALUES(?,?)", (local_patient, gpid))
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO accepted VALUES(?,?,?,?,?)",
                            (record_id, local_patient, None, user["user_id"], time.time()))
        enc = self.http.post(f"{dept}/commands", headers=auth, json={
            "type": "encounter.opened", "command_id": f"accept-enc-{record_id}",
            "resource": {"subject": {"reference": f"Patient/{local_patient}"}, "status": "planned",
                         "class": {"code": "IMP", "display": "inpatient (incoming referral)"},
                         "reasonCode": [{"text": next((n["text"] for n in task.get("note", [])), None)
                                         or task.get("description") or "referral"}],
                         "identifier": [{"system": "urn:nabd:shared-record", "value": record_id}],
                         "serviceProvider": {"display": self.org},
                         "hospitalization": {"origin": {"display": origin}},
                         "basedOn": [{"display": f"Task/{task.get('id', '?')} at {origin}"}]}})
        enc.raise_for_status()
        encounter_id = enc.json()["resource"]["id"]
        with self.lock:
            self.db.execute("UPDATE accepted SET encounter_id=? WHERE record_id=?", (encounter_id, record_id))
        return {"status": "accepted", "record_id": record_id, "origin": origin, "local_patient": local_patient,
                "encounter": encounter_id, "audit_height": r["audit_height"], "key_shares_from": r["key_shares_from"],
                "withheld_for_role": r["withheld_for_role"]}

    # ---------------------------------------------------------- identity
    def gpid_for(self, local_patient: str, match_keys: list[str], author: dict) -> str:
        r = self.db.execute("SELECT gpid FROM gpid_map WHERE local_patient=?", (local_patient,)).fetchone()
        if r:
            return self.state.resolve_gpid(r["gpid"])
        gpid = next((self.state.match_index[mk] for mk in match_keys if mk in self.state.match_index), None)
        gpid = self.state.resolve_gpid(gpid) if gpid else new_id("gp")
        with self.lock:
            self.db.execute("INSERT OR REPLACE INTO gpid_map VALUES(?,?)", (local_patient, gpid))
        self.propose("identity.link", {"gpid": gpid, "match_keys": match_keys}, author)
        return gpid

    # ------------------------------------------------------------- bridge
    def bridge_once(self) -> int:
        """Pull department logs; publish every held referral exactly once."""
        n = 0
        lan = {"X-Nabd-Lan": self.topology.get("lan_token", "")}
        for dept, url in self.topology.get("departments", {}).items():
            self.db.execute("INSERT OR IGNORE INTO bridge(dept) VALUES(?)", (dept,))
            cursor = self.db.execute("SELECT cursor FROM bridge WHERE dept=?", (dept,)).fetchone()["cursor"]
            try:
                r = self.http.get(f"{url}/events", params={"after": cursor, "limit": 500}, headers=lan)
                r.raise_for_status()
            except Exception:
                continue
            items = r.json()["items"]
            for it in items:
                ev = it["event"]
                if ev["type"] == "referral.requested" and ev["origin"]["department"] == dept:
                    if not self.db.execute("SELECT 1 FROM bridged_tasks WHERE task_id=?",
                                           (ev["resource"]["id"],)).fetchone():
                        self._bridge_referral(dept, url, ev)
                        n += 1
            if items:
                self.db.execute("UPDATE bridge SET cursor=? WHERE dept=?", (items[-1]["seq"], dept))
        return n

    def _bridge_referral(self, dept: str, url: str, ev: dict) -> None:
        task, body = ev["resource"], ev["body"]
        tok = {"Authorization": f"Bearer {self.service_token()}"}
        pid = task["for"]["reference"].split("/", 1)[1]
        patient = self.http.get(f"{url}/resources/Patient/{pid}", headers=tok).json()["resource"]
        entries = []
        for ref in body.get("include", []):
            rtype, rid = ref.split("/", 1)
            r = self.http.get(f"{url}/resources/{rtype}/{rid}", headers=tok)
            if r.status_code == 200:
                entries.append({"resource": r.json()["resource"]})
        match_keys = [i["value"] for i in patient.get("identifier", []) if i.get("system") == "urn:nabd:match"]
        # Minimum disclosure: the shared Patient carries no raw national id.
        shared_patient = {k: patient.get(k) for k in ("resourceType", "id", "name", "birthDate", "gender")}
        shared_patient["identifier"] = [{"system": "urn:nabd:match", "value": mk} for mk in match_keys]
        # Clinical text travels ONLY inside the encrypted bundle; the shared index
        # (readable by every member, pharmacies included) gets a neutral label.
        clinical = body.get("summary")
        if clinical:
            task = dict(task, note=list(task.get("note", [])) + [{"text": clinical}])
        bundle = {"resourceType": "Bundle", "type": "collection",
                  "entry": [{"resource": shared_patient}, {"resource": task}] + entries}
        author = ev["author"]
        gpid = self.gpid_for(pid, match_keys, author)
        policy = {"orgs": [body["to_org"]], "roles": PHYSICIAN_ROLES + ["admission_officer"],
                  "purposes": [body.get("purpose", "referral"), "treatment"]}
        summary = f"Referral from {self.org} to {body['to_org']}"
        with self.lock:
            self.db.execute("INSERT OR IGNORE INTO bridged_tasks VALUES(?,?)", (task["id"], None))
        self.publish(bundle, gpid, policy, author, summary, task={"dept_url": url, "task_id": task["id"]})

    def _resolve_task(self, task: dict, record_id: str, result: dict) -> None:
        try:
            self.http.post(f"{task['dept_url']}/commands", headers={"Authorization": f"Bearer {self.service_token()}"},
                           json={"type": "hold.resolved", "command_id": f"resolve-{task['task_id']}",
                                 "resource": {"id": task["task_id"], "status": "completed",
                                              "output": [{"type": {"text": "shared record"},
                                                          "valueString": record_id}]}})
        except Exception:
            pass   # the department will show the referral as still held; safe to retry

    def service_token(self) -> str:
        auth = getattr(self, "auth", None)
        if auth:  # signed session for the gateway's service account (works with demo tokens off)
            svc = next((uid for uid, u in auth.by_id.items() if u["role"] == "gateway"), None)
            if svc:
                return auth.issue(svc, ttl=600)
        return next(t for t, u in self.users.items() if u["role"] == "gateway")

    # -------------------------------------------------------------- loop
    def background(self, interval: float = 2.0) -> None:
        while not self.stop.is_set():
            try:
                if self.ledger and self.ledger.has_quorum():
                    self.retry_outbox()
                if self.topology:
                    self.bridge_once()
            except Exception as e:  # keep the loop alive
                print(f"[{self.org}] background error: {e!r}")
            self.stop.wait(interval)
