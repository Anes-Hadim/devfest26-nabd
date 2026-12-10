"""Create the founding peer network: one key pair per participant + genesis.json.

genesis.json is PUBLIC (public keys, addresses, roles) and identical on every
node; its hash is the first link of the index chain. Private keys stay in
data/keys/<ORG>.json on that participant's machine only.

Demo (one machine plays every hospital):
    python scripts/genesis.py

Pilot (each hospital on its own machine; private keys never leave it):
    python scripts/genesis.py --only H-A            # on CHU A: makes keys, writes config/members/H-A.public.json
    # each hospital sends its .public.json to the others (USB, email: it holds no secret)
    python scripts/genesis.py --combine config/members/*.public.json   # same command at every hospital
    # it prints the genesis fingerprint: the directors read it to each other by phone;
    # if one digit differs, someone was sent a tampered file
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from nabd.gateway.crypto import generate_keys  # noqa: E402
from nabd.shared.util import canonical, sha256_hex  # noqa: E402

PARTICIPANTS = {
    "H-A": {"name": "CHU A (synthetic)", "voting": True, "http": "http://127.0.0.1:8201", "raft": "127.0.0.1:9201"},
    "H-B": {"name": "CHU B (synthetic)", "voting": True, "http": "http://127.0.0.1:8202", "raft": "127.0.0.1:9202"},
    "H-C": {"name": "EHS C (synthetic)", "voting": True, "http": "http://127.0.0.1:8203", "raft": "127.0.0.1:9203"},
    "LAB-X": {"name": "Independent lab X (synthetic)", "voting": False, "http": None, "raft": None,
              "scope": {"put": ["Observation", "DiagnosticReport", "Bundle"]}},
}

def keys_for(org: str) -> dict:
    path = os.path.join(ROOT, "data", "keys", f"{org}.json")
    keys = json.load(open(path)) if os.path.exists(path) else generate_keys()
    json.dump(keys, open(path, "w"), indent=1)
    os.chmod(path, 0o600)
    return keys


def write_genesis(members: dict) -> None:
    genesis = {"network": "nabd-demo-dz", "version": 1, "members": members,
               "rules": {"consensus": "raft-majority-of-voting-hospitals", "share_threshold": "majority"}}
    json.dump(genesis, open(os.path.join(ROOT, "config", "genesis.json"), "w"), indent=2)
    voters = sum(1 for m in members.values() if m.get("voting"))
    print("genesis written:", ", ".join(members), f"({voters} voting)")
    print("genesis fingerprint:", sha256_hex(canonical(genesis))[:32])


if __name__ == "__main__":
    os.makedirs(os.path.join(ROOT, "data", "keys"), exist_ok=True)
    args = sys.argv[1:]
    if args[:1] == ["--only"] and len(args) == 2:
        org = args[1]
        if org not in PARTICIPANTS:
            sys.exit(f"unknown participant {org}; known: {', '.join(PARTICIPANTS)}")
        keys = keys_for(org)
        os.makedirs(os.path.join(ROOT, "config", "members"), exist_ok=True)
        public = dict(PARTICIPANTS[org], org=org, sign_pub=keys["sign_pub"], box_pub=keys["box_pub"])
        out = os.path.join(ROOT, "config", "members", f"{org}.public.json")
        json.dump(public, open(out, "w"), indent=2)
        print(f"private keys kept in data/keys/{org}.json (never send this file)")
        print(f"public part written to {os.path.relpath(out, ROOT)}: send it to the other hospitals")
    elif args[:1] == ["--combine"] and len(args) > 1:
        members = {}
        for path in args[1:]:
            m = json.load(open(path))
            org = m.pop("org")
            if org in members:
                sys.exit(f"{org} appears twice")
            if not m.get("sign_pub") or not m.get("box_pub"):
                sys.exit(f"{path} has no public keys")
            members[org] = m
        if sum(1 for m in members.values() if m.get("voting")) < 3:
            sys.exit("need at least 3 voting hospitals, so that one can fail and a majority remains")
        write_genesis(members)
    elif not args:
        write_genesis({org: dict(info, sign_pub=(k := keys_for(org))["sign_pub"], box_pub=k["box_pub"])
                       for org, info in PARTICIPANTS.items()})
    else:
        sys.exit(__doc__)
