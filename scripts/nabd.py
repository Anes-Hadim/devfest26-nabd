"""Start / stop / cut / restore any part of the demo network, without Docker.

    python scripts/nabd.py start            # everything (3 hospitals)
    python scripts/nabd.py status
    python scripts/nabd.py isolate gw:H-A   # cut hospital A's WAN link (it keeps working locally)
    python scripts/nabd.py reconnect gw:H-A # reconnect: Raft catches up, outbox drains
    python scripts/nabd.py isolate H-A/lab  # cut one department from the hospital LAN
    python scripts/nabd.py cut H-A/lab      # freeze one process = machine hangs (SIGSTOP)
    python scripts/nabd.py restore H-A/lab  # SIGCONT
    python scripts/nabd.py kill gw:H-A      # crash a gateway (hospital A offline to peers)
    python scripts/nabd.py start gw:H-A     # bring it back
    python scripts/nabd.py rebuild H-A/ward # destroy the ward's database, restart it empty, time the recovery
    python scripts/nabd.py stop             # stop everything
    python scripts/nabd.py reset            # stop + delete data (keeps keys)
    python scripts/nabd.py demo             # reset + start + run the full journey (repeatable)

Names: "H-A/admission" (a department), "gw:H-A" (a gateway), "H-A" (a whole hospital).

With Docker Compose (NABD_RUNTIME=docker, set inside the control container) the same
commands act on containers: kill = docker kill, cut = docker pause, rebuild = stop the
container, move its database away, start it empty.
"""
import importlib.util
import json
import os
import shutil
import signal
import subprocess
import sys
import time

import httpx

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# the repository's .env (demo settings); loaded by path, since this script's name hides the nabd package
_env = importlib.util.spec_from_file_location("nabd_env", os.path.join(ROOT, "nabd", "env.py"))
_mod = importlib.util.module_from_spec(_env)
_env.loader.exec_module(_mod)
_mod.load()
PIDS = os.path.join(ROOT, "data", "pids.json")
CONFIG = os.environ.get("NABD_CONFIG_DIR", os.path.join(ROOT, "config"))
DOCKER = os.environ.get("NABD_RUNTIME") == "docker"
DISKS = os.environ.get("NABD_DISKS", "/disks")   # docker: each hospital's volume, mounted by the control container


def container(name: str) -> str:
    """H-A/ward -> nabd-h-a-ward, gw:H-A -> nabd-gw-h-a (container names in docker-compose.yml)."""
    return "nabd-" + name.replace("gw:", "gw-").replace("/", "-").lower()


def docker(*args, check=True) -> str:
    p = subprocess.run(["docker", *args], capture_output=True, text=True, timeout=60)
    if check and p.returncode != 0:
        sys.exit(p.stderr.strip() or f"docker {' '.join(args)} failed")
    return p.stdout


def docker_states() -> dict:
    """Container state per service name: running, paused, exited..."""
    names = list(services())
    out = docker("inspect", "-f", "{{.Name}} {{.State.Status}}", *[container(n) for n in names], check=False)
    by_container = dict(line.lstrip("/").split(" ", 1) for line in out.splitlines() if " " in line)
    return {n: by_container.get(container(n), "missing") for n in names}
HOSPITALS = ["H-A", "H-B", "H-C"]


def services() -> dict:
    out = {}
    for h in HOSPITALS:
        topo = json.load(open(os.path.join(CONFIG, f"{h}.json")))
        for dept, url in topo["departments"].items():
            out[f"{h}/{dept}"] = {"module": "nabd.core", "url": url,
                                  "env": {"NABD_HOSPITAL": h, "NABD_DEPARTMENT": dept,
                                          "NABD_PORT": url.rsplit(":", 1)[1]}}
        out[f"gw:{h}"] = {"module": "nabd.gateway", "url": topo["gateway"], "env": {"NABD_ORG": h}}
    return out


def load_pids() -> dict:
    return json.load(open(PIDS)) if os.path.exists(PIDS) else {}


def save_pids(p: dict) -> None:
    os.makedirs(os.path.dirname(PIDS), exist_ok=True)
    json.dump(p, open(PIDS, "w"), indent=1)


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def select(name: str | None) -> list[str]:
    all_ = services()
    if not name or name == "all":
        return list(all_)
    if name in all_:
        return [name]
    picked = [n for n in all_ if n.startswith(name + "/") or n == f"gw:{name}"]
    if not picked:
        sys.exit(f"unknown service {name}; try: {', '.join(all_)}")
    return picked


def start(name=None):
    if DOCKER:
        docker("start", *[container(n) for n in select(name)])
        wait_ready(select(name), timeout=60)
        return
    keys_ok = all(os.path.exists(os.path.join(ROOT, "data", "keys", f"{h}.json")) for h in HOSPITALS)
    if not keys_ok or not os.path.exists(os.path.join(ROOT, "config", "genesis.json")):
        subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "genesis.py")], check=True)
    pids, svcs = load_pids(), services()
    os.makedirs(os.path.join(ROOT, "data", "logs"), exist_ok=True)
    for n in select(name):
        if n in pids and alive(pids[n]):
            continue
        log = open(os.path.join(ROOT, "data", "logs", n.replace("/", "_").replace(":", "_") + ".log"), "a")
        env = dict(os.environ, PYTHONPATH=ROOT, **svcs[n]["env"])
        p = subprocess.Popen([sys.executable, "-m", svcs[n]["module"]], cwd=ROOT, env=env, stdout=log,
                             stderr=subprocess.STDOUT, start_new_session=True)
        pids[n] = p.pid
    save_pids(pids)
    wait_ready(select(name))


def wait_ready(names, timeout=20):
    """Wait until each service answers and, for departments, has finished
    copying the other departments' events (it refuses commands until then)."""
    svcs, t0 = services(), time.time()
    for n in names:
        while time.time() - t0 < timeout:
            try:
                if not httpx.get(svcs[n]["url"] + "/status", timeout=1).json().get("recovering"):
                    break
            except Exception:
                pass
            time.sleep(0.3)
    status()


def rebuild(name, timeout=60):
    """Simulate a destroyed department PC: stop it, move its database away,
    start it empty, and time how long it takes to copy everything back."""
    svcs = services()
    if name not in svcs or name.startswith("gw:"):
        sys.exit("rebuild takes one department, e.g. H-A/ward")
    hospital, dept = name.split("/")
    signal_to(name, signal.SIGTERM, forget=True)
    data = os.path.join(DISKS, hospital, hospital) if DOCKER else os.path.join(ROOT, "data", hospital)
    graveyard = os.path.join(data, f"destroyed-{dept}-{int(time.time())}")
    os.makedirs(graveyard)
    for suffix in ("", "-wal", "-shm"):  # moved, not deleted: keep it for inspection
        f = os.path.join(data, f"{dept}.sqlite{suffix}")
        if os.path.exists(f):
            shutil.move(f, graveyard)
    print(f"  {name}: database moved to {graveyard if DOCKER else os.path.relpath(graveyard, ROOT)} (department is now empty)")
    t0 = time.time()
    start(name)
    peers = [s["url"] for n, s in svcs.items() if n.startswith(hospital + "/") and n != name]
    while time.time() - t0 < timeout:
        try:
            me = httpx.get(svcs[name]["url"] + "/status", timeout=2).json()
            fps = set()
            for url in peers:
                try:
                    fps.add(httpx.get(url + "/status", timeout=2).json()["fingerprint"])
                except Exception:
                    pass  # a peer that is down simply doesn't vote
            if not me["recovering"] and me["fingerprint"] in fps:
                print(f"  {name}: rebuilt {me['events']} events in {time.time() - t0:.1f}s, "
                      f"fingerprint {me['fingerprint']} matches the other departments")
                return
        except Exception:
            pass
        time.sleep(0.5)
    sys.exit(f"{name}: not rebuilt after {timeout}s (see `status` and data/logs)")


DOCKER_SIGNAL = {signal.SIGTERM: "stop", signal.SIGKILL: "kill", signal.SIGSTOP: "pause", signal.SIGCONT: "unpause"}


def signal_to(name, sig, forget=False):
    if DOCKER:
        states = docker_states()
        verb = DOCKER_SIGNAL[sig]
        want = {"stop": "running", "kill": "running", "pause": "running", "unpause": "paused"}[verb]
        targets = [container(n) for n in select(name) if states.get(n) == want or (verb == "stop" and states.get(n) == "paused")]
        if verb == "stop" and any(states.get(n) == "paused" for n in select(name)):
            docker("unpause", *[container(n) for n in select(name) if states.get(n) == "paused"], check=False)
        if targets:
            docker(verb, *targets, check=False)
        return
    pids = load_pids()
    for n in select(name):
        if n in pids and alive(pids[n]):
            os.kill(pids[n], sig)
            if forget:
                for _ in range(50):
                    if not alive(pids[n]):
                        break
                    time.sleep(0.1)
        if forget:
            pids.pop(n, None)
    save_pids(pids)


def network(name, isolated: bool):
    svcs = services()
    for n in select(name):
        r = httpx.post(svcs[n]["url"] + "/admin/network", json={"isolated": isolated},
                       headers={"X-Nabd-Admin": os.environ.get("NABD_ADMIN_TOKEN", "admin-dev")}, timeout=10)
        print(f"  {n}: {r.json()}")


def status():
    if DOCKER:
        svcs = services()
        for n, st in docker_states().items():
            print(f"  {n:16s} {svcs[n]['url']:28s} {st}")
        return
    pids, svcs = load_pids(), services()
    for n, s in svcs.items():
        state = "stopped"
        if n in pids and alive(pids[n]):
            try:
                httpx.get(s["url"] + "/status", timeout=0.8)
                state = "up"
            except Exception:
                state = "CUT (frozen)" if alive(pids[n]) else "down"
        print(f"  {n:16s} {s['url']:24s} {state}")


if __name__ == "__main__":
    cmd, arg = (sys.argv[1:] + [None, None])[:2]
    if cmd == "start":
        start(arg)
    elif cmd == "stop":
        signal_to(arg, signal.SIGCONT); signal_to(arg, signal.SIGTERM, forget=True); status()
    elif cmd == "kill":
        signal_to(arg, signal.SIGKILL, forget=True); status()
    elif cmd == "cut":
        signal_to(arg, signal.SIGSTOP); print(f"cut {arg}")
    elif cmd == "restore":
        signal_to(arg, signal.SIGCONT); print(f"restored {arg}")
    elif cmd == "isolate":
        network(arg, True)
    elif cmd == "reconnect":
        network(arg, False)
    elif cmd == "status":
        status()
    elif cmd == "rebuild":
        rebuild(arg)
    elif cmd == "reset":
        signal_to(None, signal.SIGCONT); signal_to(None, signal.SIGTERM, forget=True)
        for h in HOSPITALS:
            shutil.rmtree(os.path.join(ROOT, "data", h), ignore_errors=True)
        print("data reset (keys kept)")
    elif cmd == "demo":
        signal_to(None, signal.SIGCONT); signal_to(None, signal.SIGTERM, forget=True)
        for h in HOSPITALS:
            shutil.rmtree(os.path.join(ROOT, "data", h), ignore_errors=True)
        start(None)
        sys.stdout.flush()
        sys.exit(subprocess.call([sys.executable, os.path.join(ROOT, "scripts", "demo_journey.py")]))
    else:
        print(__doc__)
