"""Cryptography for the peer network (all from the open-source `cryptography` lib).

  Ed25519      every hospital signs its index entries and HTTP calls
  X25519+AES   "sealed boxes": a key share is encrypted to one recipient only
  AES-128-GCM  each shared document is encrypted with its own random key
  Shamir       that key is split t-of-n across hospitals: no single hospital
               (not even the one storing the ciphertext) can read a record,
               and losing one hospital does not lose access
"""
from __future__ import annotations

import base64
import os
import secrets

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

b64e = lambda b: base64.b64encode(b).decode()
b64d = lambda s: base64.b64decode(s)
_RAW = dict(encoding=serialization.Encoding.Raw, format=serialization.PublicFormat.Raw)
_RAW_PRIV = dict(encoding=serialization.Encoding.Raw, format=serialization.PrivateFormat.Raw,
                 encryption_algorithm=serialization.NoEncryption())


def generate_keys() -> dict:
    s, x = Ed25519PrivateKey.generate(), X25519PrivateKey.generate()
    return {"sign_priv": b64e(s.private_bytes(**_RAW_PRIV)), "sign_pub": b64e(s.public_key().public_bytes(**_RAW)),
            "box_priv": b64e(x.private_bytes(**_RAW_PRIV)), "box_pub": b64e(x.public_key().public_bytes(**_RAW))}


def sign(sign_priv: str, data: bytes) -> str:
    return b64e(Ed25519PrivateKey.from_private_bytes(b64d(sign_priv)).sign(data))


def verify(sign_pub: str, data: bytes, sig: str) -> bool:
    try:
        Ed25519PublicKey.from_public_bytes(b64d(sign_pub)).verify(b64d(sig), data)
        return True
    except Exception:
        return False


def _kdf(shared: bytes) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=b"nabd-seal-v1").derive(shared)


def seal(box_pub: str, plaintext: bytes) -> dict:
    eph = X25519PrivateKey.generate()
    key = _kdf(eph.exchange(X25519PublicKey.from_public_bytes(b64d(box_pub))))
    nonce = os.urandom(12)
    return {"epk": b64e(eph.public_key().public_bytes(**_RAW)), "nonce": b64e(nonce),
            "ct": b64e(AESGCM(key).encrypt(nonce, plaintext, None))}


def open_sealed(box_priv: str, sealed: dict) -> bytes:
    me = X25519PrivateKey.from_private_bytes(b64d(box_priv))
    key = _kdf(me.exchange(X25519PublicKey.from_public_bytes(b64d(sealed["epk"]))))
    return AESGCM(key).decrypt(b64d(sealed["nonce"]), b64d(sealed["ct"]), None)


def encrypt_document(plaintext: bytes, aad: bytes) -> tuple[bytes, bytes]:
    """Returns (key16, nonce||ciphertext). The aad binds the ciphertext to its record id."""
    key, nonce = AESGCM.generate_key(bit_length=128), os.urandom(12)
    return key, nonce + AESGCM(key).encrypt(nonce, plaintext, aad)


def decrypt_document(key: bytes, blob: bytes, aad: bytes) -> bytes:
    return AESGCM(key).decrypt(blob[:12], blob[12:], aad)


# ---------------------------------------------------------- Shamir t-of-n
_P = 2 ** 521 - 1  # Mersenne prime, larger than any 128-bit key


def split_secret(secret: bytes, n: int, t: int) -> list[tuple[int, int]]:
    if not 1 <= t <= n:
        raise ValueError("need 1 <= t <= n")
    coeffs = [int.from_bytes(secret, "big")] + [secrets.randbelow(_P) for _ in range(t - 1)]
    return [(x, sum(c * pow(x, i, _P) for i, c in enumerate(coeffs)) % _P) for x in range(1, n + 1)]


def combine_shares(shares: list[tuple[int, int]], size: int = 16) -> bytes:
    secret = 0
    for i, (xi, yi) in enumerate(shares):
        num, den = 1, 1
        for j, (xj, _) in enumerate(shares):
            if i != j:
                num, den = (num * -xj) % _P, (den * (xi - xj)) % _P
        secret = (secret + yi * num * pow(den, -1, _P)) % _P
    return secret.to_bytes(size, "big")
