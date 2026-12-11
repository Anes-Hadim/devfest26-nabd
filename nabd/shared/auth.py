"""Offline staff login, the same on every department PC and on the gateway.

* Passwords are stored as scrypt hashes (Python standard library, no external
  identity provider: the Autonomy criterion).
* A successful login returns a *signed session token*. Any node of the same
  hospital can check it with the hospital's session secret, without asking a
  login server: a department cut from the LAN still accepts its staff.
* The token carries only the user id and an expiry. Role and name are read
  from the hospital's user list at each request, so removing a user from the
  list ends their access on the next restart, whatever tokens they hold.
* Five wrong passwords lock the account on that node for 60 seconds.
* Demo tokens (`tok-H-A-er_nurse`) are accepted only while
  NABD_ALLOW_DEMO_TOKENS is not "0". A real installation sets it to 0.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import threading
import time

SCRYPT_N, SCRYPT_R, SCRYPT_P = 2 ** 14, 8, 1
SESSION_TTL_S = 12 * 3600  # one shift
MAX_FAILURES, LOCK_S = 5, 60


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32)
    return f"scrypt${SCRYPT_N}${salt.hex()}${dk.hex()}"


def check_password(password: str, stored: str | None) -> bool:
    try:
        algo, n, salt, dk = (stored or "").split("$")
        if algo != "scrypt":
            return False
        got = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=int(n), r=SCRYPT_R, p=SCRYPT_P,
                             dklen=len(bytes.fromhex(dk)))
        return hmac.compare_digest(got, bytes.fromhex(dk))
    except (ValueError, TypeError):
        return False


def _b64(b: bytes) -> str:
    return base64.urlsafe_b64encode(b).rstrip(b"=").decode()


def _unb64(s: str) -> bytes:
    return base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))


class LoginFailed(Exception):
    pass


def demo_tokens_allowed() -> bool:
    return os.environ.get("NABD_ALLOW_DEMO_TOKENS", "1") != "0"


class Auth:
    def __init__(self, hospital: str, users: list[dict], secret: str, allow_demo: bool | None = None):
        self.hospital, self.secret = hospital, secret.encode()
        self.by_id = {u["user_id"]: u for u in users if u["hospital"] == hospital}
        allow = demo_tokens_allowed() if allow_demo is None else allow_demo
        self.by_token = {u["token"]: u for u in self.by_id.values() if u.get("token")} if allow else {}
        self._fail: dict[str, list] = {}
        self._lock = threading.Lock()

    # ---- sessions
    def issue(self, user_id: str, ttl: int = SESSION_TTL_S) -> str:
        payload = _b64(json.dumps({"u": user_id, "h": self.hospital, "exp": int(time.time()) + ttl},
                                  separators=(",", ":")).encode())
        sig = _b64(hmac.new(self.secret, payload.encode(), hashlib.sha256).digest())
        return f"s1.{payload}.{sig}"

    def resolve(self, token: str) -> dict | None:
        if not token:
            return None
        if not token.startswith("s1."):
            return self.by_token.get(token)
        try:
            _, payload, sig = token.split(".")
            want = _b64(hmac.new(self.secret, payload.encode(), hashlib.sha256).digest())
            if not hmac.compare_digest(sig, want):
                return None
            claims = json.loads(_unb64(payload))
        except (ValueError, json.JSONDecodeError):
            return None
        if claims.get("h") != self.hospital or claims.get("exp", 0) < time.time():
            return None
        return self.by_id.get(claims.get("u"))

    # ---- login
    def login(self, user_id: str, password: str) -> dict:
        now = time.time()
        with self._lock:
            fails, locked_until = self._fail.get(user_id, [0, 0])
            if locked_until > now:
                raise LoginFailed(f"too many attempts; try again in {int(locked_until - now) + 1} s")
        user = self.by_id.get(user_id)
        ok = check_password(password, (user or {}).get("password"))
        with self._lock:
            if not ok:
                fails += 1
                self._fail[user_id] = [0, now + LOCK_S] if fails >= MAX_FAILURES else [fails, 0]
                raise LoginFailed("wrong user name or password")
            self._fail.pop(user_id, None)
        return {"token": self.issue(user_id), "expires_in": SESSION_TTL_S, "user": public(user)}


def public(user: dict) -> dict:
    return {k: user[k] for k in ("user_id", "name", "role", "hospital") if k in user}


def session_secret(hospital: str, topology: dict | None) -> str:
    return os.environ.get("NABD_SESSION_SECRET") or (topology or {}).get("session_secret") or f"session-{hospital}-dev"


def secret_ok(given: str, expected: str) -> bool:
    """Constant-time comparison for the LAN and admin tokens."""
    import hmac
    return bool(given) and hmac.compare_digest(given.encode(), expected.encode())


def admin_token() -> str | None:
    """The operator key for failure controls and enrollment votes. A real installation
    (demo tokens off) must set its own NABD_ADMIN_TOKEN: the public default is refused there."""
    tok = os.environ.get("NABD_ADMIN_TOKEN")
    if tok:
        return tok
    return "admin-dev" if demo_tokens_allowed() else None
