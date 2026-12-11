"""Cryptography for the peer network. Nothing here is hand-written cryptography:
every primitive comes from a widely used open-source library.

  Ed25519      every hospital signs its index entries and HTTP calls    PyCA `cryptography`
  AES-128-GCM  each shared document is encrypted with its own random key  PyCA `cryptography`
  Sealed box   a key piece is encrypted so only one hospital can open it   libsodium (PyNaCl)
  Shamir       the document key is split t-of-n across hospitals: no      pycryptodome
               single hospital (not even the one storing the ciphertext)
               can read a record, and losing one hospital loses no access

Hospital keys are raw X25519 / Ed25519 keys, the same format for all three
libraries, so `genesis.json` and `data/keys/` do not depend on which one is used.
"""
from __future__ import annotations

import base64
import os

from Crypto.Protocol.SecretSharing import Shamir
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from nacl.public import PrivateKey as BoxPrivateKey
from nacl.public import PublicKey as BoxPublicKey
from nacl.public import SealedBox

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


def seal(box_pub: str, plaintext: bytes) -> dict:
    """libsodium sealed box (crypto_box_seal): one-time X25519 key + XSalsa20-Poly1305."""
    return {"alg": "sealedbox", "ct": b64e(SealedBox(BoxPublicKey(b64d(box_pub))).encrypt(plaintext))}


def open_sealed(box_priv: str, sealed: dict) -> bytes:
    if sealed.get("alg") != "sealedbox":
        raise ValueError("unknown sealing format")
    return SealedBox(BoxPrivateKey(b64d(box_priv))).decrypt(b64d(sealed["ct"]))


def encrypt_document(plaintext: bytes, aad: bytes) -> tuple[bytes, bytes]:
    """Returns (key16, nonce||ciphertext). The aad binds the ciphertext to its record id."""
    key, nonce = AESGCM.generate_key(bit_length=128), os.urandom(12)
    return key, nonce + AESGCM(key).encrypt(nonce, plaintext, aad)


def decrypt_document(key: bytes, blob: bytes, aad: bytes) -> bytes:
    return AESGCM(key).decrypt(blob[:12], blob[12:], aad)


# ---------------------------------------------------------- Shamir t-of-n
# pycryptodome's Shamir works in GF(2^128) on exactly 16-byte secrets: our AES-128 keys.
# Shares keep the (x, y) integer form the gateway already stores and sends.

def split_secret(secret: bytes, n: int, t: int) -> list[tuple[int, int]]:
    if not 1 <= t <= n:
        raise ValueError("need 1 <= t <= n")
    if len(secret) != 16:
        raise ValueError("Shamir splitting takes a 16-byte key")
    return [(x, int.from_bytes(y, "big")) for x, y in Shamir.split(t, n, secret)]


def combine_shares(shares: list[tuple[int, int]], size: int = 16) -> bytes:
    return Shamir.combine([(int(x), int(y).to_bytes(16, "big")) for x, y in shares])
