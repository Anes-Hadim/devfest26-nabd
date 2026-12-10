"""Back up and restore one hospital; prove a restored hospital catches up from its peers.

What is backed up, and why
  * every department database (events, resources, beds, stock, local audit chain)
  * the gateway database: encrypted copies, this hospital's sealed key pieces,
    the outbox (shared updates still waiting for a majority), the local patient
    to global patient map, and accepted referrals
  Copies are taken with SQLite's online backup API, so they are consistent
  while the hospital keeps working.

What is NOT backed up, on purpose
  * the shared log (Raft journal). Every other hospital holds it: after a
    restore the hospital starts with an empty journal and copies the whole
    log back from its peers. The peers ARE the backup of the shared log.
  * private keys (data/keys/<ORG>.json). They go on a separate offline medium
    (a USB key in the director's safe), never next to the data backups.

    python scripts/backup.py backup  H-A                # -> backups/H-A-<time>/
    python scripts/backup.py verify  backups/H-A-<time>  # checksums only
    python scripts/backup.py restore H-A backups/H-A-<time>   # hospital must be stopped
    python scripts/backup.py drill   H-A                # backup, lose the disk, restore, catch up, measure
"""
import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time

import httpx

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NABD = [sys.executable, os.path.join(ROOT, "scripts", "nabd.py")]


def topo(org):
    return json.load(open(os.path.join(ROOT, "config", f"{org}.json")))


def gw_status(org, timeout=1.5):
    return httpx.get(topo(org)["gateway"] + "/status", timeout=timeout).json()


def peers(org):
    g = json.load(open(os.path.join(ROOT, "config", "genesis.json")))
    return [o for o, m in g["members"].items() if m.get("voting") and o != org]


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def databases(org):
    """(name in backup, live path) for every database of this hospital."""
    data = os.path.join(ROOT, "data", org)
    out = [(f"{d}.sqlite", os.path.join(data, f"{d}.sqlite")) for d in topo(org)["departments"]]
    out.append(("gateway.sqlite", os.path.join(data, "gateway", "gateway.sqlite")))
    return out


def backup(org, out_root=None):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    dest = os.path.join(out_root or os.path.join(ROOT, "backups"), f"{org}-{stamp}")
    os.makedirs(dest, exist_ok=True)
    os.chmod(dest, 0o700)
    files = {}
    for name, live in databases(org):
        if not os.path.exists(live):
            continue
        target = os.path.join(dest, name)
        src, dst = sqlite3.connect(live), sqlite3.connect(target)
        with dst:
            src.backup(dst)          # consistent snapshot, safe while the node runs
        src.close(); dst.close()
        os.chmod(target, 0o600)
        files[name] = {"sha256": sha256(target), "rows": count_rows(target)}
    try:
        st = gw_status(org)
        index = {"height": st["height"], "head": st["head"]}
    except Exception:
        index = None
    manifest = {"org": org, "taken_at": stamp, "files": files, "index_at_backup": index,
                "not_included": ["shared log (re-synced from peers)", "private keys (kept offline)"]}
    json.dump(manifest, open(os.path.join(dest, "manifest.json"), "w"), indent=1)
    print(f"backup of {org}: {len(files)} databases -> {dest}")
    return dest


def count_rows(path):
    db = sqlite3.connect(path)
    t = "events" if db.execute("SELECT 1 FROM sqlite_master WHERE name='events'").fetchone() else "outbox"
    n = db.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
    db.close()
    return {t: n}


def verify(dest):
    m = json.load(open(os.path.join(dest, "manifest.json")))
    bad = [n for n, f in m["files"].items() if sha256(os.path.join(dest, n)) != f["sha256"]]
    if bad:
        sys.exit(f"backup corrupted or modified: {bad}")
    print(f"backup {dest}: {len(m['files'])} files, checksums OK")
    return m


def running(org):
    try:
        gw_status(org, timeout=0.8)
        return True
    except Exception:
        return False


def restore(org, dest):
    m = verify(dest)
    if m["org"] != org:
        sys.exit(f"this backup belongs to {m['org']}, not {org}")
    if running(org):
        sys.exit(f"{org} is running: stop it first (python scripts/nabd.py stop {org})")
    for name, live in databases(org):
        if name not in m["files"]:
            continue
        os.makedirs(os.path.dirname(live), exist_ok=True)
        for suffix in ("-wal", "-shm"):          # stale write-ahead files would corrupt the copy
            if os.path.exists(live + suffix):
                os.remove(live + suffix)
        shutil.copy2(os.path.join(dest, name), live)
    gw_dir = os.path.join(ROOT, "data", org, "gateway")
    for f in os.listdir(gw_dir):                 # shared log: start empty, copy it back from peers
        if f.startswith("raft."):
            os.remove(os.path.join(gw_dir, f))
    print(f"restored {org} from {dest}; its shared log will be copied back from {peers(org)} on start")


def caught_up(org, timeout=60):
    """Time until this hospital's copy of the shared log equals its peers'."""
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            me = gw_status(org)
            others = [gw_status(p) for p in peers(org)]
            if others and all(o["height"] == me["height"] and o["head"] == me["head"] for o in others):
                return time.time() - t0, me
        except Exception:
            pass
        time.sleep(0.3)
    sys.exit(f"{org} did not catch up within {timeout}s")


def drill(org):
    """Backup -> peers keep working -> disk lost -> restore -> catch up -> check."""
    if not running(org):
        sys.exit(f"start the network first (python scripts/nabd.py demo)")
    dest = backup(org)
    m = json.load(open(os.path.join(dest, "manifest.json")))
    subprocess.run(NABD + ["stop", org], check=True, stdout=subprocess.DEVNULL)
    t_fail = time.time()
    print(f"{org} stopped; its disk is lost (data/{org} deleted)")
    shutil.rmtree(os.path.join(ROOT, "data", org))
    # Life goes on at the other hospitals: one of them writes a new shared entry
    # that the failed hospital never saw, so the catch-up has something to prove.
    b = peers(org)[0]
    inbox = httpx.get(topo(b)["gateway"] + "/index/inbox", headers={"Authorization": f"Bearer tok-{b}-er_physician"},
                      timeout=10).json()["items"]
    if inbox:
        httpx.post(topo(b)["gateway"] + "/access", headers={"Authorization": f"Bearer tok-{b}-er_physician"},
                   json={"record_id": inbox[0]["record_id"], "purpose": "treatment"}, timeout=20)
    peer_height = gw_status(b)["height"]
    print(f"meanwhile {b} keeps working: shared log at height {peer_height}")
    restore(org, dest)
    t_start = time.time()
    subprocess.run(NABD + ["start", org], check=True, stdout=subprocess.DEVNULL)
    dt, st = caught_up(org)
    lan = {"X-Nabd-Lan": topo(org)["lan_token"]}
    ok = True
    for name, f in m["files"].items():
        if "events" not in f["rows"]:
            continue
        dept = name.removesuffix(".sqlite")
        n = len(httpx.get(topo(org)["departments"][dept] + "/events", params={"after": 0, "limit": 2000},
                          headers=lan, timeout=10).json()["items"])
        ok &= n >= f["rows"]["events"]
        print(f"  {dept:10s} events at backup {f['rows']['events']:4d}, after restore {n:4d}")
    total = time.time() - t_fail
    print(f"{org} restored and caught up: shared log height {st['height']} (peers {peer_height}), "
          f"{dt:.1f}s after start, {total:.1f}s from disk loss to service")
    row = {"run": time.strftime("%Y-%m-%dT%H:%M:%S"), "scenario": "disk-loss-restore",
           "failure": f"{org}'s data disk lost (all departments and gateway)",
           "available": "other hospitals kept agreeing and reading; restored departments from backup",
           "held": "work done at the failed site after the last backup (recovery point = backup interval)",
           "recovery_s": round(total, 2), "catch_up_s": round(dt, 2), "events_ok": ok}
    with open(os.path.join(ROOT, "data", "metrics.jsonl"), "a") as f:
        f.write(json.dumps(row) + "\n")
    if not ok:
        sys.exit("department data missing after restore")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["backup", "verify", "restore", "drill"])
    ap.add_argument("arg1")
    ap.add_argument("arg2", nargs="?")
    a = ap.parse_args()
    if a.cmd == "backup":
        backup(a.arg1, a.arg2)
    elif a.cmd == "verify":
        verify(a.arg1)
    elif a.cmd == "restore":
        if not a.arg2:
            sys.exit("usage: restore <ORG> <backup dir>")
        restore(a.arg1, a.arg2)
    else:
        drill(a.arg1)


if __name__ == "__main__":
    main()
