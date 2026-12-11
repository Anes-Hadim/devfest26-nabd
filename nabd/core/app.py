"""One department node (admission, ward, lab, pharmacy, surgery, radiology).

Every department runs this same program with its own SQLite file, so any
department keeps working when another department, the hospital LAN, or the
outside world is down. Departments replicate by *pulling* each other's event
logs (gossip): an event created in Admission reaches the Lab even if the
Admission->Lab link is down, as long as some path exists (e.g. via the Ward).

Run:  NABD_HOSPITAL=H-A NABD_DEPARTMENT=lab NABD_PORT=8103 python -m nabd.core
"""
from __future__ import annotations

import json
import os
import threading
import time
from contextlib import asynccontextmanager
from dataclasses import dataclass, field

import httpx
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from fastapi.middleware.cors import CORSMiddleware

from nabd.core import worklist
from nabd.core.rules import build_event
from nabd.core.store import Rejected, Store
from nabd.shared.auth import Auth, LoginFailed, admin_token, public, secret_ok, session_secret
from nabd.shared.catalog import AUDIT_READERS, DEPARTMENTS
from nabd.shared.organisation import DEFAULT, Organisation, OrganisationError
from nabd.shared.events import Command
from nabd.shared.hlc import HLC
from nabd.shared.util import normalize_name

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


@dataclass
class Ctx:
    hospital: str
    department: str
    store: Store
    hlc: HLC
    users: dict
    peers: dict
    lan_token: str
    admin_token: str | None
    match_secret: str
    stale_after: float
    isolated: bool = False
    # Rebuild mode: a department that starts with an empty database (new PC, or
    # its file was destroyed) refuses commands until it has copied everything
    # from every other department. Otherwise it could, e.g., define the "beds"
    # pool a second time before the original definition arrives.
    recovering: bool = False
    caught_up: set = field(default_factory=set)
    started_at: float = field(default_factory=time.time)
    recovered_in_s: float | None = None
    stop: threading.Event = field(default_factory=threading.Event)
    auth: Auth | None = None  # offline login (signed sessions); None in unit tests
    org: Organisation = DEFAULT  # this hospital's departments, roles and who may do what


def load_ctx() -> Ctx:
    hospital = os.environ["NABD_HOSPITAL"]
    dept = os.environ["NABD_DEPARTMENT"]
    if dept not in DEPARTMENTS:
        raise SystemExit(f"unknown department {dept}")
    topo_path = os.environ.get("NABD_TOPOLOGY", os.path.join(ROOT, "config", f"{hospital}.json"))
    topo = json.load(open(topo_path))
    if dept not in topo["departments"]:
        raise SystemExit(f"{hospital} has no {dept} department in {topo_path}")
    try:
        org = Organisation(list(topo["departments"]), topo.get("organisation"))
    except OrganisationError as e:
        raise SystemExit(f"{topo_path}: {e}")
    data_dir = os.environ.get("NABD_DATA_DIR", os.path.join(ROOT, "data", hospital))
    os.makedirs(data_dir, exist_ok=True)
    store = Store(os.path.join(data_dir, f"{dept}.sqlite"), dept)
    peers = {d: u for d, u in topo["departments"].items() if d != dept}
    store.set_peers(peers)
    users_path = os.environ.get("NABD_USERS", os.path.join(ROOT, "fixtures", "users.json"))
    auth = Auth(hospital, json.load(open(users_path)), session_secret(hospital, topo))
    users = auth.by_token  # demo tokens, empty when NABD_ALLOW_DEMO_TOKENS=0
    worklist.CIVIL.update(birth_days=int(topo.get("civil_status_birth_days", 5)),  # 20 in the southern wilayas
                          holidays=list(topo.get("public_holidays", [])))  # religious holidays, set each year
    return Ctx(hospital=hospital, department=dept, store=store, hlc=HLC(f"{hospital}/{dept}", store.last_hlc()),
               users=users, peers=peers, lan_token=os.environ.get("NABD_LAN_TOKEN", topo.get("lan_token", "lan-dev")),
               admin_token=admin_token(),
               match_secret=os.environ.get("NABD_MATCH_SECRET", topo.get("match_secret", "match-dev")),
               stale_after=float(topo.get("stale_after_seconds", 20)),
               recovering=store.is_empty() and bool(peers), auth=auth, org=org)


class Login(BaseModel):
    username: str
    password: str


PULL_LIMIT = 500


def finish_recovery(ctx: Ctx, forced: bool = False) -> None:
    ctx.recovering = False
    ctx.recovered_in_s = round(time.time() - ctx.started_at, 2)
    ctx.store.audit({"user_id": "system", "role": "system"}, "recovery", ctx.department,
                    f"{'forced' if forced else 'complete'}: {ctx.store.event_count()} events in {ctx.recovered_in_s}s")


def replication_loop(ctx: Ctx, interval: float = 1.0) -> None:
    """Pull new events from every peer department; idempotent by event_id."""
    client = httpx.Client(timeout=2.0, headers={"X-Nabd-Lan": ctx.lan_token})
    while not ctx.stop.is_set():
        if not ctx.isolated:
            for peer in ctx.store.peers():
                try:
                    r = client.get(f"{peer['url']}/events", params={"after": peer["cursor"], "limit": PULL_LIMIT})
                    r.raise_for_status()
                    items = r.json()["items"]
                    for it in items:
                        ctx.hlc.observe(it["event"]["hlc"])
                        ctx.store.ingest(it["event"])
                    ctx.store.peer_update(peer["dept"], cursor=items[-1]["seq"] if items else None, ok=True)
                    if len(items) < PULL_LIMIT:  # we have everything this peer has
                        ctx.caught_up.add(peer["dept"])
                except Exception as e:  # peer down / isolated: keep working locally
                    ctx.store.peer_update(peer["dept"], ok=False, error=type(e).__name__)
            ctx.store.retry_parked()
            if ctx.recovering and ctx.caught_up >= set(ctx.peers):
                finish_recovery(ctx)
        ctx.stop.wait(interval)


def create_app(ctx: Ctx | None = None, replicate: bool = True) -> FastAPI:
    ctx = ctx or load_ctx()

    @asynccontextmanager
    async def lifespan(app):
        t = None
        if replicate:
            t = threading.Thread(target=replication_loop, args=(ctx,), daemon=True)
            t.start()
        yield
        ctx.stop.set()

    app = FastAPI(title=f"Nabd {ctx.hospital} / {ctx.department}", lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    app.state.ctx = ctx

    # ---------------------------------------------------------------- auth
    def current_user(authorization: str = Header(default="")) -> dict:
        token = authorization.removeprefix("Bearer ").strip()
        user = ctx.users.get(token) or (ctx.auth.resolve(token) if ctx.auth else None)
        if not user:
            raise HTTPException(401, "unknown or missing token")
        return user

    def lan_peer(x_nabd_lan: str = Header(default="")):
        if ctx.isolated:
            raise HTTPException(503, "department isolated (simulated network cut)")
        if not secret_ok(x_nabd_lan, ctx.lan_token):
            raise HTTPException(401, "not a peer of this hospital")

    def freshness(row: dict) -> dict:
        if row["owner"] == ctx.department:
            return {"owner": row["owner"], "authoritative": True, "stale": False}
        peer = next((p for p in ctx.store.peers() if p["dept"] == row["owner"]), None)
        last = peer and peer["last_ok"]
        age = None if not last else round(time.time() - last, 1)
        return {"owner": row["owner"], "authoritative": False, "last_heard_from_owner_s": age,
                "stale": age is None or age > ctx.stale_after}

    def view(row: dict) -> dict:
        return {"resource": json.loads(row["data"]), "version": row["version"], "freshness": freshness(row)}

    @app.post("/auth/login")
    def login(body: Login):
        if not ctx.auth:
            raise HTTPException(501, "login not configured on this node")
        try:
            out = ctx.auth.login(body.username, body.password)
        except LoginFailed as e:
            ctx.store.audit({"user_id": body.username, "role": "?"}, "login", ctx.department, "denied")
            raise HTTPException(401, str(e))
        ctx.store.audit(out["user"], "login", ctx.department, "ok")
        return out

    @app.get("/auth/me")
    def me(user: dict = Depends(current_user)):
        return public(user)

    # ------------------------------------------------------------ commands
    @app.post("/commands")
    def command(cmd: Command, user: dict = Depends(current_user)):
        if cmd.command_id and ctx.store.has_event(f"ev-{cmd.command_id}"):
            return {"status": "duplicate", "event_id": f"ev-{cmd.command_id}"}  # safe retry
        if ctx.recovering:
            ctx.store.audit(user, f"command:{cmd.type}", str(cmd.resource.get("id", "")), "denied:recovering")
            waiting = sorted(set(ctx.peers) - ctx.caught_up)
            raise HTTPException(503, f"this department is rebuilding its data from the others; "
                                     f"still waiting for: {', '.join(waiting)}")
        try:
            event = build_event(cmd, user, ctx)
            ctx.store.commit_local(event)
        except HTTPException as e:
            ctx.store.audit(user, f"command:{cmd.type}", str(cmd.resource.get("id", "")), f"denied:{e.status_code}")
            raise
        except Rejected as e:
            ctx.store.audit(user, f"command:{cmd.type}", str(cmd.resource.get("id", "")), "rejected")
            raise HTTPException(409, str(e))
        res = event["resource"]
        ctx.store.audit(user, f"command:{cmd.type}", f"{res['resourceType']}/{res['id']}", "ok")
        return {"status": event["status"], "event_id": event["event_id"],
                "resource": {"resourceType": res["resourceType"], "id": res["id"]}}

    # --------------------------------------------------------------- reads
    def check_read(user, rtype):
        if not ctx.org.can_read(user["role"], rtype):
            ctx.store.audit(user, "read", rtype, "denied")
            raise HTTPException(403, f"role {user['role']} may not read {rtype}")

    @app.get("/resources/{rtype}/{rid}")
    def read_one(rtype: str, rid: str, user: dict = Depends(current_user)):
        check_read(user, rtype)
        row = ctx.store.get(rtype, rid)
        if not row:
            raise HTTPException(404, "not found (may not have replicated yet)")
        ctx.store.audit(user, "read", f"{rtype}/{rid}", "ok")
        return view(row)

    @app.get("/resources/{rtype}")
    def search(rtype: str, patient: str | None = None, status: str | None = None,
               user: dict = Depends(current_user)):
        check_read(user, rtype)
        rows = ctx.store.search(rtype, patient, status)
        ctx.store.audit(user, "search", f"{rtype}?patient={patient}", f"ok:{len(rows)}")
        return {"items": [view(r) for r in rows]}

    @app.get("/resources/{rtype}/{rid}/history")
    def history(rtype: str, rid: str, user: dict = Depends(current_user)):
        check_read(user, rtype)
        ctx.store.audit(user, "history", f"{rtype}/{rid}", "ok")
        return {"items": ctx.store.history(rtype, rid)}

    @app.get("/patients/duplicates")
    def duplicates(user: dict = Depends(current_user)):
        """Candidate duplicate identities (same blinded NIN, or same name + birth date)."""
        check_read(user, "Patient")
        groups: dict[str, list] = {}
        for row in ctx.store.search("Patient"):
            p = json.loads(row["data"])
            if p.get("active") is False:   # already merged into another record
                continue
            keys = [i["value"] for i in p.get("identifier", []) if i.get("system") == "urn:nabd:match"]
            n = (p.get("name") or [{}])[0]
            keys.append("name:" + normalize_name(n.get("family", "")) + normalize_name(" ".join(n.get("given", [])))
                        + ":" + str(p.get("birthDate")))
            for k in keys:
                groups.setdefault(k, []).append(p["id"])
        dups = [{"key": k[:16], "patients": sorted(set(v))} for k, v in groups.items() if len(set(v)) > 1]
        return {"candidates": dups}

    @app.get("/worklist")
    def get_worklist(include_done: bool = False, user: dict = Depends(current_user)):
        """What waits for this department, how far its own orders got, its patients, its held items."""
        out = worklist.worklist(ctx.store, ctx.department, user["role"], include_done, org=ctx.org)
        ctx.store.audit(user, "worklist", ctx.department, f"ok:{len(out['to_do'])}+{len(out['my_orders'])}")
        return out | {"isolated": ctx.isolated, "stale_departments": stale_departments()}

    @app.get("/orders/status")
    def order_status(patient: str, user: dict = Depends(current_user)):
        """Fulfilment status of every order for one patient (pharmacy, lab, imaging, surgery)."""
        items = worklist.orders(ctx.store, user["role"], patient, org=ctx.org)
        ctx.store.audit(user, "orders", f"Patient/{patient}", f"ok:{len(items)}")
        return {"patient": patient, "items": items, "stale_departments": stale_departments()}

    @app.get("/reports/activity")
    def report(hours: float = 24, user: dict = Depends(current_user)):
        """Administration: activity counts, bed occupancy, stock, open orders, overdue declarations.
        Aggregates only: no names or record ids leave this endpoint."""
        if user["role"] not in ("hospital_manager", "admission_officer"):
            ctx.store.audit(user, "report", "activity", "denied")
            raise HTTPException(403, f"role {user['role']} may not read the activity report")
        now = time.time()
        out = worklist.activity(ctx.store, now - hours * 3600, now)
        ctx.store.audit(user, "report", "activity", "ok")
        return out | {"department_copy": ctx.department, "stale_departments": stale_departments()}

    def stale_departments() -> list[str]:
        now = time.time()
        return sorted(p["dept"] for p in ctx.store.peers()
                      if not p["last_ok"] or now - p["last_ok"] > ctx.stale_after)

    @app.get("/escrow")
    def escrow(user: dict = Depends(current_user)):
        check_read(user, "nabd:Pool")
        return {"pools": ctx.store.pools(), "grants": ctx.store.grants()}

    # ------------------------------------------------------ replication API
    @app.get("/events", dependencies=[Depends(lan_peer)])
    def events(after: int = Query(0), limit: int = Query(500, le=2000)):
        return {"department": ctx.department, "items": ctx.store.events_after(after, limit)}

    # ---------------------------------------------------- status and audit
    @app.get("/status")
    def status():
        now = time.time()
        return {
            "hospital": ctx.hospital, "department": ctx.department, "isolated": ctx.isolated,
            "recovering": ctx.recovering, "recovered_in_s": ctx.recovered_in_s,
            "waiting_for": sorted(set(ctx.peers) - ctx.caught_up) if ctx.recovering else [],
            "events": ctx.store.event_count(), "fingerprint": ctx.store.fingerprint(),
            "peers": [{"dept": p["dept"], "cursor": p["cursor"], "last_error": p["last_error"],
                       "last_ok_s_ago": None if not p["last_ok"] else round(now - p["last_ok"], 1)}
                      for p in ctx.store.peers()],
            "parked": len(ctx.store.parked()),
            "held": len(ctx.store.search("Task", status="requested")),
            "organisation": ctx.org.fingerprint,  # must be the same on every PC of the hospital
            "label": ctx.org.labels.get(ctx.department),  # this hospital's own name for the department
        }

    @app.get("/parked")
    def parked(user: dict = Depends(current_user)):
        return {"items": ctx.store.parked()}

    @app.get("/audit")
    def audit(user: dict = Depends(current_user), limit: int = 200):
        # who read which record: for the people who answer for it, not for every member of staff
        if user["role"] not in AUDIT_READERS:
            ctx.store.audit(user, "read:audit", ctx.department, "denied")
            raise HTTPException(403, "only the privacy officer and the manager read the audit log")
        return {"items": ctx.store.audit_rows(limit), "verify": ctx.store.audit_verify()}

    @app.get("/catalog")
    def catalog():
        """The operation catalog, so UIs can build forms and buttons per role."""
        return ctx.org.catalog()

    # ------------------------------------------- demo: simulate a cable cut
    @app.post("/admin/network")
    def network(payload: dict, x_nabd_admin: str = Header(default="")):
        if not ctx.admin_token or not secret_ok(x_nabd_admin, ctx.admin_token):
            raise HTTPException(401, "admin token required")
        ctx.isolated = bool(payload.get("isolated"))
        ctx.store.audit({"user_id": "admin", "role": "admin"}, "network", ctx.department,
                        "isolated" if ctx.isolated else "reconnected")
        return {"isolated": ctx.isolated}

    @app.post("/admin/recovery")
    def force_recovery(x_nabd_admin: str = Header(default="")):
        """Leave rebuild mode without waiting for every peer (e.g. another PC is
        also dead). A human decision: whatever only that PC held is still missing."""
        if not ctx.admin_token or not secret_ok(x_nabd_admin, ctx.admin_token):
            raise HTTPException(401, "admin token required")
        if ctx.recovering:
            finish_recovery(ctx, forced=True)
        return {"recovering": ctx.recovering, "events": ctx.store.event_count()}

    # The staff interface, served by the department's own PC: no Internet, no other server.
    # Mounted last, so every API route above takes precedence. Build it with `cd ui && npm run build`.
    ui = os.environ.get("NABD_UI_DIR") or os.path.join(os.path.dirname(__file__), "..", "..", "ui", "out")
    if os.path.isdir(ui):
        app.mount("/", StaticFiles(directory=ui, html=True), name="ui")

    return app
