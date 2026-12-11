"""Manage a hospital's staff accounts (offline: no external identity provider).

    python scripts/accounts.py list
    python scripts/accounts.py add H-A H-A-nurse-2 "Lina (ward nurse)" ward_nurse   # asks for a password
    python scripts/accounts.py passwd H-A-er_nurse                                  # asks for a new password
    python scripts/accounts.py remove H-A-nurse-2
    python scripts/accounts.py demo-passwords        # every account without a password gets "nabd-demo"

The file is fixtures/users.json, or the file named by NABD_USERS. It holds
scrypt hashes, never passwords. Restart the hospital's nodes after a change.
In a real installation also set NABD_ALLOW_DEMO_TOKENS=0 so only real logins work.
"""
import getpass
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from nabd.shared.auth import hash_password  # noqa: E402
from nabd.shared.catalog import ROLES  # noqa: E402

PATH = os.environ.get("NABD_USERS", os.path.join(ROOT, "fixtures", "users.json"))
DEMO_PASSWORD = "nabd-demo"


def load():
    return json.load(open(PATH))


def save(users):
    json.dump(users, open(PATH, "w"), indent=1, ensure_ascii=False)
    open(PATH, "a").write("\n")


def ask():
    p1 = getpass.getpass("new password: ")
    if len(p1) < 8:
        sys.exit("at least 8 characters")
    if getpass.getpass("again: ") != p1:
        sys.exit("passwords differ")
    return p1


def main(argv):
    cmd = argv[0] if argv else "list"
    users = load()
    if cmd == "list":
        for u in users:
            print(f"  {u['hospital']:6s} {u['user_id']:28s} {u['role']:18s} {'password set' if u.get('password') else 'NO PASSWORD'}")
    elif cmd == "add":
        hospital, user_id, name, role = argv[1:5]
        if role not in ROLES:
            sys.exit(f"unknown role {role}; roles: {', '.join(ROLES)}")
        if any(u["user_id"] == user_id for u in users):
            sys.exit(f"{user_id} exists")
        users.append({"hospital": hospital, "user_id": user_id, "name": name, "role": role,
                      "password": hash_password(ask())})
        save(users); print(f"added {user_id}")
    elif cmd == "passwd":
        u = next((u for u in users if u["user_id"] == argv[1]), None) or sys.exit(f"no user {argv[1]}")
        u["password"] = hash_password(ask()); save(users); print(f"password changed for {argv[1]}")
    elif cmd == "remove":
        users = [u for u in users if u["user_id"] != argv[1]]; save(users); print(f"removed {argv[1]}")
    elif cmd == "demo-passwords":
        n = 0
        for u in users:
            if not u.get("password") and u["role"] != "gateway":
                u["password"] = hash_password(DEMO_PASSWORD); n += 1
        save(users); print(f"{n} accounts now use the demo password '{DEMO_PASSWORD}'")
    else:
        print(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
