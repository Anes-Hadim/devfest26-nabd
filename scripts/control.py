"""Mission control: lets the dashboard press the failure buttons.

A web page cannot restart a process that has crashed, so this small service,
running on the demo machine, turns button presses into `scripts/nabd.py`
commands. It listens on 127.0.0.1 only and every action needs the admin token.

    python scripts/control.py            # http://127.0.0.1:8300/docs

    GET  /services                       every department and gateway: up / down / frozen, plus its /status
    POST /actions {"action": "kill", "target": "gw:H-A"}
         actions: start stop kill cut restore isolate reconnect rebuild
         targets: "H-A/ward" (department), "gw:H-A" (gateway), "H-A" (whole hospital)
    POST /drill {"hospital": "H-A"}      backup -> disk loss -> restore -> catch-up, timed
    GET  /metrics                        recovery measurements (data/metrics.jsonl)

Header for POST: X-Nabd-Admin: <NABD_ADMIN_TOKEN, default admin-dev>
"""
import concurrent.futures as cf
import hmac
import importlib.util
import json
import os
import subprocess
import sys

import httpx
import uvicorn
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_spec = importlib.util.spec_from_file_location("nabd_cli", os.path.join(ROOT, "scripts", "nabd.py"))
ctl = importlib.util.module_from_spec(_spec)  # scripts/nabd.py (its name would clash with the nabd package)
_spec.loader.exec_module(ctl)

# same rule as the nodes: the public default key only while demo tokens are on
ADMIN = os.environ.get("NABD_ADMIN_TOKEN") or ("admin-dev" if os.environ.get("NABD_ALLOW_DEMO_TOKENS", "1") != "0" else "")
ACTIONS = {"start", "stop", "kill", "cut", "restore", "isolate", "reconnect", "rebuild"}
TIMEOUT = {"rebuild": 90, "start": 40}

app = FastAPI(title="Nabd mission control")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def admin(token: str):
    if not ADMIN or not hmac.compare_digest(token.encode(), ADMIN.encode()):
        raise HTTPException(401, "admin token required")


def targets() -> set:
    names = set(ctl.services())
    return names | set(ctl.HOSPITALS)


def probe(item):
    name, svc, pid = item
    out = {"name": name, "url": svc["url"], "kind": "gateway" if name.startswith("gw:") else "department",
           "hospital": name.removeprefix("gw:").split("/")[0], "state": "stopped", "status": None}
    if ctl.DOCKER:   # pid holds the container state here
        if pid == "paused":
            out["state"] = "frozen"
            return out
        if pid != "running":
            return out
    if (ctl.DOCKER and pid == "running") or (pid and not ctl.DOCKER and ctl.alive(pid)):
        try:
            out["status"] = httpx.get(svc["url"] + "/status", timeout=0.8).json()
            out["state"] = "isolated" if out["status"].get("isolated") else "up"
        except Exception:
            out["state"] = "frozen"  # process alive but not answering (SIGSTOP)
    return out


@app.get("/services")
def services():
    pids, svcs = (ctl.docker_states() if ctl.DOCKER else ctl.load_pids()), ctl.services()
    with cf.ThreadPoolExecutor(16) as pool:
        items = list(pool.map(probe, [(n, s, pids.get(n)) for n, s in svcs.items()]))
    return {"items": items}


@app.post("/actions")
def action(body: dict, x_nabd_admin: str = Header(default="")):
    admin(x_nabd_admin)
    act, target = body.get("action"), body.get("target")
    if act not in ACTIONS:
        raise HTTPException(422, f"action must be one of {sorted(ACTIONS)}")
    if target not in targets():
        raise HTTPException(422, f"unknown target {target}")
    if act == "rebuild" and (target.startswith("gw:") or "/" not in target):
        raise HTTPException(422, "rebuild takes one department, e.g. H-A/ward")
    try:
        p = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "nabd.py"), act, target], cwd=ROOT,
                           capture_output=True, text=True, timeout=TIMEOUT.get(act, 20))
    except subprocess.TimeoutExpired:
        raise HTTPException(504, f"{act} {target} still running after {TIMEOUT.get(act, 20)} s")
    return {"action": act, "target": target, "ok": p.returncode == 0, "output": (p.stdout + p.stderr)[-2000:]}


@app.post("/drill")
def drill(body: dict, x_nabd_admin: str = Header(default="")):
    admin(x_nabd_admin)
    h = body.get("hospital", "H-A")
    if h not in ctl.HOSPITALS:
        raise HTTPException(422, f"unknown hospital {h}")
    if ctl.DOCKER:
        raise HTTPException(501, "the backup drill runs in the non-Docker setup (python scripts/backup.py drill); "
                                 "under Docker use the other scenarios, or `docker compose down` / `up` for a cold restart")
    p = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "backup.py"), "drill", h], cwd=ROOT,
                       capture_output=True, text=True, timeout=180)
    return {"ok": p.returncode == 0, "output": (p.stdout + p.stderr)[-3000:]}


@app.get("/metrics")
def metrics(limit: int = 50):
    path = os.path.join(ROOT, "data", "metrics.jsonl")
    rows = [json.loads(line) for line in open(path)] if os.path.exists(path) else []
    return {"items": rows[-limit:]}


if __name__ == "__main__":
    # 127.0.0.1 only; in its container it listens on the container's interface and Docker publishes it on 127.0.0.1
    uvicorn.run(app, host=os.environ.get("NABD_CONTROL_HOST", "127.0.0.1"), port=int(os.environ.get("NABD_CONTROL_PORT", "8300")), log_level="warning")
