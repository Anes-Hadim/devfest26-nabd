"""Create the founding peer network: one key pair per participant + genesis.json.

genesis.json is PUBLIC (public keys, addresses, roles) and identical on every
node; its hash is the first link of the index chain. Private keys stay in
data/keys/<ORG>.json on that participant's machine only.

In a real pilot each hospital runs `--only <ORG>` on its own machine and sends
its public keys to the others; the founding directors sign the combined file.
Here we generate all of them for the demo.

    python scripts/genesis.py            # 3 hospitals + 1 independent lab
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from nabd.gateway.crypto import generate_keys  # noqa: E402

PARTICIPANTS = {
    "H-A": {"name": "CHU A (synthetic)", "voting": True, "http": "http://127.0.0.1:8201", "raft": "127.0.0.1:9201"},
    "H-B": {"name": "CHU B (synthetic)", "voting": True, "http": "http://127.0.0.1:8202", "raft": "127.0.0.1:9202"},
    "H-C": {"name": "EHS C (synthetic)", "voting": True, "http": "http://127.0.0.1:8203", "raft": "127.0.0.1:9203"},
    "LAB-X": {"name": "Independent lab X (synthetic)", "voting": False, "http": None, "raft": None,
              "scope": {"put": ["Observation", "DiagnosticReport", "Bundle"]}},
}

if __name__ == "__main__":
    os.makedirs(os.path.join(ROOT, "data", "keys"), exist_ok=True)
    members = {}
    for org, info in PARTICIPANTS.items():
        path = os.path.join(ROOT, "data", "keys", f"{org}.json")
        keys = json.load(open(path)) if os.path.exists(path) else generate_keys()
        json.dump(keys, open(path, "w"), indent=1)
        os.chmod(path, 0o600)
        members[org] = dict(info, sign_pub=keys["sign_pub"], box_pub=keys["box_pub"])
    genesis = {"network": "nabd-demo-dz", "version": 1, "members": members,
               "rules": {"consensus": "raft-majority-of-voting-hospitals", "share_threshold": "majority"}}
    json.dump(genesis, open(os.path.join(ROOT, "config", "genesis.json"), "w"), indent=2)
    print("genesis written:", ", ".join(members))
