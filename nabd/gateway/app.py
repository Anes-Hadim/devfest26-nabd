"""HTTP API of a hospital peer gateway.

Two audiences:
  * hospital staff/UI (Bearer token, same users as the departments)
  * other gateways (/peer/*, every request signed with the hospital's Ed25519 key)

Run:  NABD_ORG=H-A python -m nabd.gateway
"""
from __future__ import annotations

import base64
import json
import os
import threading
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware

from nabd.gateway.ledger import NoQuorum
from nabd.gateway.node import Gateway
from nabd.shared.auth import Auth, LoginFailed, admin_token, public, secret_ok, session_secret
from nabd.shared.catalog import PUBLISHERS

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def load_gateway() -> Gateway:
    org = os.environ["NABD_ORG"]
    genesis = json.load(open(os.environ.get("NABD_GENESIS", os.path.join(ROOT, "config", "genesis.json"))))
    keys = json.load(open(os.environ.get("NABD_KEYS", os.path.join(ROOT, "data", "keys", f"{org}.json"))))
    topo_path = os.environ.get("NABD_TOPOLOGY", os.path.join(ROOT, "config", f"{org}.json"))
    topology = json.load(open(topo_path)) if os.path.exists(topo_path) else None
    users_path = os.environ.get("NABD_USERS", os.path.join(ROOT, "fixtures", "users.json"))
    auth = Auth(org, json.load(open(users_path)), session_secret(org, topology))
    data_dir = os.environ.get("NABD_DATA_DIR", os.path.join(ROOT, "data", org, "gateway"))
    gw = Gateway(org, genesis, keys, data_dir, topology, auth.by_token)
    gw.auth = auth
    return gw


def create_app(gw: Gateway | None = None) -> FastAPI:
    gw = gw or load_gateway()

    @asynccontextmanager
    async def lifespan(app):
        t = threading.Thread(target=gw.background, daemon=True)
        t.start()
        yield
        gw.stop.set()

    app = FastAPI(title=f"Nabd gateway {gw.org}", lifespan=lifespan)
    app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
    app.state.gw = gw

    def admin_ok(given: str) -> bool:
        expected = admin_token()
        return bool(expected) and secret_ok(given, expected)

    def user(authorization: str = Header(default="")) -> dict:
        tok = authorization.removeprefix("Bearer ").strip()
        u = gw.users.get(tok) or (gw.auth.resolve(tok) if gw.auth else None)
        if not u:
            raise HTTPException(401, "unknown token")
        return u

    async def peer(request: Request) -> str:
        if gw.isolated:
            raise HTTPException(503, "isolated")
        body = await request.body()
        path = request.url.path + (f"?{request.url.query}" if request.url.query else "")
        try:
            return gw.verify_peer(request.method, path, body, request.headers)
        except PermissionError as e:
            raise HTTPException(401, str(e))

    # -------------------------------------------------------- staff API
    @app.post("/publish")
    def publish(payload: dict, u: dict = Depends(user)):
        """Share a FHIR resource/Bundle directly (the bridge does this for referrals).
        `summary` is stored in the shared index in clear: keep it a neutral label
        (e.g. "Discharge prescription"), never clinical detail. Corrections can
        specify the parent_version the editor saw before going offline."""
        if u["role"] not in PUBLISHERS | {"gateway"}:
            raise HTTPException(403, "role may not publish")
        parent = payload.get("parent_version")
        if parent is not None:
            rec = gw.state.records.get(payload.get("record_id"))
            if type(parent) is not int or not rec or str(parent) not in rec["versions"]:
                raise HTTPException(422, "unknown parent version")
        author = {"user_id": u["user_id"], "role": u["role"]}
        gpid = payload.get("gpid") or gw.gpid_for(payload["local_patient"], payload.get("match_keys", []), author)
        return gw.publish(payload["document"], gpid, payload["policy"], author, payload.get("summary", ""),
                          record_id=payload.get("record_id"), parent_version=parent)

    @app.post("/access")
    def access(payload: dict, u: dict = Depends(user)):
        try:
            return gw.access(payload["record_id"], payload.get("purpose", "treatment"), u)
        except NoQuorum:
            raise HTTPException(503, "cannot reach a majority of hospitals: authorization cannot be confirmed "
                                     "(local records remain available in the departments)")

    @app.post("/identity/merge")
    def merge(payload: dict, u: dict = Depends(user)):
        if u["role"] != "admission_officer":
            raise HTTPException(403, "only admission officers confirm identity merges")
        return gw.propose("identity.merge", {"keep": payload["keep"], "merge": payload["merge"]},
                          {"user_id": u["user_id"], "role": u["role"]})

    @app.post("/records/{record_id}/resolve")
    def resolve(record_id: str, payload: dict, u: dict = Depends(user)):
        if u["role"] not in PUBLISHERS:
            raise HTTPException(403, "only a clinician who may publish records chooses between versions")
        return gw.propose("record.resolve", {"record_id": record_id, "version": payload["version"]},
                          {"user_id": u["user_id"], "role": u["role"]})

    # --------------------------------------------- index (metadata only)
    @app.get("/index/inbox")
    def inbox(u: dict = Depends(user)):
        """Records shared with this hospital (what the admissions desk sees arriving)."""
        out = []
        for r in gw.state.records.values():
            meta = r["versions"][str(r["current"])]
            if gw.org in (meta.get("policy") or {}).get("orgs", []) or r["owner"] == gw.org:
                with gw.lock:
                    acc = gw.db.execute("SELECT local_patient, encounter_id FROM accepted WHERE record_id=?",
                                        (r["record_id"],)).fetchone()
                out.append({"record_id": r["record_id"], "gpid": r["gpid"], "origin": r["owner"],
                            "version": r["current"], "summary": meta.get("summary"), "ts": meta.get("ts"),
                            "accepted": bool(acc and acc["encounter_id"]),
                            "local_patient": acc["local_patient"] if acc and acc["encounter_id"] else None})
        return {"items": out}

    @app.get("/index/patients/{gpid}")
    def patient(gpid: str, u: dict = Depends(user)):
        gpid = gw.state.resolve_gpid(gpid)
        ident = gw.state.identities.get(gpid)
        if not ident:
            raise HTTPException(404, "unknown patient")
        return {"gpid": gpid, "records": [{"record_id": rid, "origin": gw.state.records[rid]["owner"],
                                           "version": gw.state.records[rid]["current"]} for rid in ident["records"]]}

    @app.get("/index/log")
    def log(limit: int = 50, u: dict = Depends(user)):
        return {"height": gw.state.height, "head": gw.state.head, "items": gw.state.log[-limit:]}

    @app.get("/index/disputes")
    def disputes(u: dict = Depends(user)):
        return {"items": gw.state.disputes}

    # ------------------------------------------- break-glass review
    @app.get("/index/break-glass")
    def break_glass(status: str = "pending", u: dict = Depends(user)):
        """Emergency reads of THIS hospital's records, for its privacy officer.
        status: pending | reviewed | all."""
        if u["role"] != "privacy_officer":
            raise HTTPException(403, "only the privacy officer reviews emergency access")
        out = []
        for rid, d in gw.state.decisions.items():
            if not d.get("break_glass") or gw.state.records[d["record_id"]]["owner"] != gw.org:
                continue
            review = gw.state.reviews.get(rid)
            if status == "pending" and review or status == "reviewed" and not review:
                continue
            out.append({"request_id": rid, "record_id": d["record_id"], "by_org": d["org"], "by_user": d["user"],
                        "purpose": d["purpose"], "audit_height": d["height"], "review": review})
        return {"items": out}

    @app.post("/index/break-glass/{request_id}/review")
    def review_break_glass(request_id: str, payload: dict, u: dict = Depends(user)):
        """Record the verdict in the shared log: 'justified' or 'not justified', with a note."""
        if u["role"] != "privacy_officer":
            raise HTTPException(403, "only the privacy officer reviews emergency access")
        try:
            return gw.propose("access.review", {"request_id": request_id, "verdict": payload.get("verdict"),
                                                "note": payload.get("note", "")},
                              {"user_id": u["user_id"], "role": u["role"]}, queue_if_offline=False)
        except NoQuorum:
            raise HTTPException(503, "cannot reach a majority of hospitals: retry when connected")

    # ---------------------------------------------------------- metrics
    @app.get("/metrics")
    def metrics(limit: int = 50):
        """Recovery measurements written by the demo and the restore drill
        (data/metrics.jsonl): failure, what stayed available, what was held, time."""
        path = os.path.join(ROOT, "data", "metrics.jsonl")
        if not os.path.exists(path):
            return {"items": []}
        rows = [json.loads(line) for line in open(path) if line.strip()]
        return {"items": rows[-limit:]}

    @app.get("/index/members")
    def members():
        return {o: {k: m.get(k) for k in ("name", "voting", "status", "http", "scope")}
                for o, m in gw.state.members.items()}

    @app.post("/auth/login")
    def login(body: dict):
        """Staff who work on no department node (privacy officer) log in here."""
        if not gw.auth:
            raise HTTPException(501, "login not configured on this gateway")
        try:
            return gw.auth.login(str(body.get("username", "")), str(body.get("password", "")))
        except LoginFailed as e:
            raise HTTPException(401, str(e))

    @app.get("/auth/me")
    def me(u: dict = Depends(user)):
        return public(u)

    @app.get("/status")
    def status():
        return {"org": gw.org, "isolated": gw.isolated, "raft": gw.ledger.raft_status(),
                "quorum": gw.ledger.has_quorum(),
                "height": gw.state.height, "head": gw.state.head, "records": len(gw.state.records),
                "outbox_pending": sum(1 for j in gw.outbox() if j["status"] == "pending")}

    @app.get("/outbox")
    def outbox(u: dict = Depends(user)):
        return {"items": gw.outbox()}

    @app.post("/admin/network")
    def network(payload: dict, x_nabd_admin: str = Header(default="")):
        """Simulate cutting this hospital's WAN link (demo of isolation + recovery)."""
        if not admin_ok(x_nabd_admin):
            raise HTTPException(401, "admin token required")
        gw.set_isolated(bool(payload.get("isolated")))
        return {"isolated": gw.isolated}

    # ------------------------------------------------------ enrollment
    @app.post("/members/propose")
    def member_propose(payload: dict, x_nabd_admin: str = Header(default="")):
        if not admin_ok(x_nabd_admin):
            raise HTTPException(401, "admin token required")
        return gw.propose("member.propose", payload, {"user_id": "admin", "role": "admin"})

    @app.post("/members/approve")
    def member_approve(payload: dict, x_nabd_admin: str = Header(default="")):
        if not admin_ok(x_nabd_admin):
            raise HTTPException(401, "admin token required")
        return gw.propose("member.approve", {"org": payload["org"]}, {"user_id": "admin", "role": "admin"})

    @app.post("/learner/entries")
    def learner_entry(entry: dict):
        """A clinic/lab/pharmacy (non-voting) submits an entry it signed itself.
        Any hospital gateway accepts it, so no hospital is a single entry point."""
        try:
            gw.check_learner_entry(entry)
            return gw.ledger.propose(entry)
        except PermissionError as e:
            raise HTTPException(403, str(e))
        except NoQuorum:
            raise HTTPException(503, "no quorum, retry later")

    @app.post("/learner/access")
    def learner_access(entry: dict):
        """Signed access.request from a secondary participant; same policy, same audit."""
        try:
            return gw.learner_access(entry)
        except PermissionError as e:
            raise HTTPException(403, str(e))
        except NoQuorum:
            raise HTTPException(503, "no quorum, retry later")

    # ------------------------------------------------ incoming referrals
    @app.post("/referrals/{record_id}/accept")
    def accept_referral(record_id: str, authorization: str = Header(default=""), u: dict = Depends(user)):
        """Admissions desk of the receiving hospital takes the patient in."""
        if u["role"] != "admission_officer":
            raise HTTPException(403, "only admission officers accept incoming referrals")
        if record_id not in gw.state.records:
            raise HTTPException(404, "unknown record")
        try:
            return gw.accept_referral(record_id, u, authorization.removeprefix("Bearer ").strip())
        except NoQuorum:
            raise HTTPException(503, "cannot reach a majority of hospitals: retry when connected")
        except LookupError as e:
            raise HTTPException(409, str(e))

    # ------------------------------------------------- peer-to-peer API
    @app.post("/peer/blobs")
    async def peer_blob(request: Request, org: str = Depends(peer)):
        p = json.loads(await request.body())
        try:
            gw.store_blob(p["blob_id"], base64.b64decode(p["data"]), org)
        except ValueError as e:
            raise HTTPException(400, str(e))
        return {"ok": True}

    @app.get("/peer/blobs/{blob_id}")
    def peer_get_blob(blob_id: str, org: str = Depends(peer)):
        data = gw.get_blob(blob_id)
        if data is None:
            raise HTTPException(404, "no such blob")
        return {"blob_id": blob_id, "data": base64.b64encode(data).decode()}

    @app.post("/peer/shares")
    async def peer_share(request: Request, org: str = Depends(peer)):
        p = json.loads(await request.body())
        gw.store_share(p["record_id"], p["version"], p["sealed"], org)
        return {"ok": True}

    @app.get("/peer/shares/{record_id}/{version}")
    def peer_get_share(record_id: str, version: int, request_id: str, org: str = Depends(peer)):
        try:
            return gw.release_share(org, record_id, version, request_id)
        except PermissionError as e:
            raise HTTPException(403, str(e))
        except LookupError as e:
            raise HTTPException(404, str(e))

    return app
