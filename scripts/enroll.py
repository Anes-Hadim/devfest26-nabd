"""Enroll a secondary participant (clinic, lab, pharmacy) by majority vote.

No central registry: the participant makes its own keys, sends the PUBLIC part
to the hospitals, one hospital proposes it, and it becomes active only when a
majority of voting hospitals approved (2 of 3). The vote is an entry in the
shared index, so every hospital can see who let whom in, and when.

    python scripts/enroll.py keys PH-Y                       # on the pharmacy's PC
    python scripts/enroll.py propose PH-Y --via H-A --name "Pharmacie Y" --put MedicationDispense
    python scripts/enroll.py approve PH-Y --via H-B          # second hospital: now active
    python scripts/enroll.py status

Adding a VOTING hospital also changes the Raft cluster itself; that is a
planned operation (see docs/ENROLLMENT.md), not this script.
"""
import argparse
import json
import os
import sys

import httpx

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from nabd.gateway.crypto import generate_keys  # noqa: E402

GENESIS = json.load(open(os.environ.get("NABD_GENESIS", os.path.join(ROOT, "config", "genesis.json"))))
ADMIN = {"X-Nabd-Admin": os.environ.get("NABD_ADMIN_TOKEN", "admin-dev")}


def keys(org: str) -> dict:
    path = os.path.join(ROOT, "data", "keys", f"{org}.json")
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        json.dump(generate_keys(), open(path, "w"), indent=1)
        os.chmod(path, 0o600)
    k = json.load(open(path))
    return {"sign_pub": k["sign_pub"], "box_pub": k["box_pub"]}


def gw(org: str) -> str:
    return GENESIS["members"][org]["http"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["keys", "propose", "approve", "status"])
    ap.add_argument("org", nargs="?")
    ap.add_argument("--via", default="H-A", help="hospital whose admin casts the vote")
    ap.add_argument("--name", default=None)
    ap.add_argument("--put", nargs="*", default=[], help="resource types it may publish")
    a = ap.parse_args()
    if a.cmd == "keys":
        print(json.dumps({"org": a.org, **keys(a.org)}, indent=1))
    elif a.cmd == "propose":
        body = {"org": a.org, "name": a.name or a.org, "voting": False, "scope": {"put": a.put}, **keys(a.org)}
        print(httpx.post(gw(a.via) + "/members/propose", json=body, headers=ADMIN, timeout=10).json())
    elif a.cmd == "approve":
        print(httpx.post(gw(a.via) + "/members/approve", json={"org": a.org}, headers=ADMIN, timeout=10).json())
    else:
        print(json.dumps(httpx.get(gw(a.via) + "/index/members", timeout=10).json(), indent=1))


if __name__ == "__main__":
    main()
