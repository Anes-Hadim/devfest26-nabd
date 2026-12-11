"""One-shot setup for the Docker network (the `init` service in docker-compose.yml).

Plays what each hospital's IT does at installation, for three synthetic hospitals:
  * private keys, written ONLY to that hospital's own disk (volume h-a-disk, ...);
  * the public genesis.json and each hospital's topology (container names instead of
    127.0.0.1), written to the shared read-only `net` volume.
Idempotent: existing keys are kept, so `docker compose up` again restarts the same network.
"""
import json
import os
import re
import sys

ROOT = "/app"
sys.path.insert(0, ROOT)
from nabd.gateway.crypto import generate_keys  # noqa: E402
from nabd.shared.util import canonical, sha256_hex  # noqa: E402

sys.path.insert(0, os.path.join(ROOT, "scripts"))
from genesis import PARTICIPANTS  # noqa: E402  (names, roles and scopes stay defined in one place)

NET, DISKS, OPS = "/app/net", "/disks", "/app/data"
HOSPITALS = ["H-A", "H-B", "H-C"]
host = lambda org: org.lower()  # H-A -> h-a


def keys(path):
    if os.path.exists(path):
        return json.load(open(path))
    os.makedirs(os.path.dirname(path), exist_ok=True)
    k = generate_keys()
    json.dump(k, open(path, "w"), indent=1)
    os.chmod(path, 0o600)
    return k


os.makedirs(NET, exist_ok=True)
members = {}
for org, info in PARTICIPANTS.items():
    # a hospital's private keys live on its own disk; the lab's on the operator's (demo) disk
    k = keys(os.path.join(DISKS, org, "keys", f"{org}.json") if org in HOSPITALS else os.path.join(OPS, "keys", f"{org}.json"))
    m = dict(info, sign_pub=k["sign_pub"], box_pub=k["box_pub"])
    if org in HOSPITALS:
        port = info["http"].rsplit(":", 1)[1]
        m["http"] = f"http://gw-{host(org)}:{port}"
        m["raft"] = f"gw-{host(org)}:{info['raft'].rsplit(':', 1)[1]}"
    members[org] = m

genesis = {"network": "nabd-docker-dz", "version": 1, "members": members,
           "rules": {"consensus": "raft-majority-of-voting-hospitals", "share_threshold": "majority"}}
json.dump(genesis, open(os.path.join(NET, "genesis.json"), "w"), indent=2)

for org in HOSPITALS:
    topo = json.load(open(os.path.join(ROOT, "config", f"{org}.json")))
    topo["departments"] = {d: re.sub(r"//127\.0\.0\.1:", f"//{host(org)}-{d}:", u) for d, u in topo["departments"].items()}
    topo["gateway"] = members[org]["http"]
    json.dump(topo, open(os.path.join(NET, f"{org}.json"), "w"), indent=2)

print("network ready:", ", ".join(members))
print("genesis fingerprint:", sha256_hex(canonical(genesis))[:32])
