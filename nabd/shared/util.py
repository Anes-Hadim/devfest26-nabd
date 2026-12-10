"""Small helpers shared by core and gateway."""
from __future__ import annotations

import hashlib
import hmac
import json
import os
import secrets
import time
import unicodedata


def new_id(prefix: str) -> str:
    """Globally unique, roughly time-sortable id that needs no coordination.

    Every department/hospital can mint ids offline without collisions, which is
    what makes offline registration and ordering possible at all.
    """
    return f"{prefix}-{int(time.time() * 1000):011x}{secrets.token_hex(5)}"


def canonical(obj) -> bytes:
    """Deterministic JSON encoding used for hashing and signatures."""
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def normalize_identifier(value: str) -> str:
    v = unicodedata.normalize("NFKC", value or "")
    return "".join(ch for ch in v if ch.isalnum()).upper()


def normalize_name(value: str) -> str:
    v = unicodedata.normalize("NFKD", value or "").lower()
    return "".join(ch for ch in v if ch.isalpha())


def match_key(identifier: str, secret: str) -> str:
    """Keyed hash of a national identifier (NIN / CHIFA number).

    Hospitals can find "same patient?" without ever exchanging the raw number:
    the shared file only carries this blinded key.
    """
    return hmac.new(secret.encode(), normalize_identifier(identifier).encode(), hashlib.sha256).hexdigest()


def env(name: str, default: str | None = None) -> str:
    v = os.environ.get(name, default)
    if v is None:
        raise RuntimeError(f"missing environment variable {name}")
    return v
