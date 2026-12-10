"""Light client for secondary participants: clinics, independent labs, pharmacies.

Why a client and not a full peer: a community pharmacy or a small clinic has
one PC and an unreliable link. It does not vote in consensus, does not store
the shared index and holds no key shares. It only:
  * signs its own entries with its own Ed25519 key (it is accountable for them),
  * submits them through ANY hospital gateway (falls back to the next one, so
    no hospital is a single point of entry),
  * reads records shared WITH it: the shared index decides, the hospitals that
    hold key shares release them only for that committed decision.

What it may publish is limited by the scope voted at enrollment (for example a
lab may publish Observation / DiagnosticReport, never an Encounter).

    c = LearnerClient.from_files("PH-Y", hospitals={"H-A": url, "H-B": url, "H-C": url})
    c.read(record_id, purpose="dispensing", role="pharmacist", user_id="PH-Y-1")
"""
from __future__ import annotations

import base64
import json
import os
import time

import httpx

from nabd.gateway import crypto
from nabd.gateway.state import IndexState
from nabd.shared.hlc import HLC
from nabd.shared.util import new_id, sha256_hex

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


class Refused(Exception):
    """The network answered and said no (not enrolled, out of scope, denied)."""


class LearnerClient:
    def __init__(self, org: str, keys: dict, hospitals: dict[str, str], timeout: float = 5.0):
        self.org, self.keys, self.hospitals = org, keys, hospitals
        self.http = httpx.Client(timeout=timeout)
        self.hlc = HLC(f"{org}/client")

    @classmethod
    def from_files(cls, org: str, hospitals: dict[str, str]) -> "LearnerClient":
        keys = json.load(open(os.path.join(ROOT, "data", "keys", f"{org}.json")))
        return cls(org, keys, hospitals)

    # ------------------------------------------------------------ signing
    def entry(self, kind: str, body: dict, role: str, user_id: str) -> dict:
        e = {"entry_id": new_id(f"{self.org}-ent"), "kind": kind, "org": self.org,
             "author": {"user_id": user_id, "role": role}, "ts": self.hlc.now(), "body": body}
        e["sig"] = crypto.sign(self.keys["sign_priv"], IndexState.signing_bytes(e))
        return e

    def _headers(self, method: str, path: str, body: bytes = b"") -> dict:
        ts = str(int(time.time()))
        msg = f"{method}\n{path}\n{ts}\n{sha256_hex(body)}".encode()
        return {"X-Nabd-Org": self.org, "X-Nabd-Ts": ts, "X-Nabd-Sig": crypto.sign(self.keys["sign_priv"], msg)}

    def _post_any(self, path: str, payload: dict) -> tuple[str, dict]:
        """Try each hospital in turn; the same signed entry is safe to resend (same entry_id)."""
        last = None
        for org, url in self.hospitals.items():
            try:
                r = self.http.post(url + path, json=payload)
            except httpx.HTTPError as e:
                last = f"{org}: {e!r}"
                continue
            if r.status_code == 403:
                raise Refused(r.json().get("detail"))
            if r.status_code == 200:
                return org, r.json()
            last = f"{org}: {r.status_code} {r.text[:80]}"
        raise ConnectionError(f"no hospital reachable or no quorum ({last})")

    # -------------------------------------------------------------- API
    def submit(self, kind: str, body: dict, role: str, user_id: str) -> dict:
        via, result = self._post_any("/learner/entries", self.entry(kind, body, role, user_id))
        return dict(result, via=via)

    def read(self, record_id: str, purpose: str, role: str, user_id: str) -> dict:
        t0 = time.time()
        req = self.entry("access.request", {"request_id": new_id(f"{self.org}-req"), "record_id": record_id,
                                            "purpose": purpose}, role, user_id)
        via, d = self._post_any("/learner/access", req)
        if not d["granted"]:
            return {"granted": False, "reason": d["reason"], "audit_height": d["audit_height"], "via": via}
        shares, sources = [], []
        for holder in d["share_holders"]:
            if len(shares) >= d["threshold"]:
                break
            path = f"/peer/shares/{record_id}/{d['version']}?request_id={req['body']['request_id']}"
            try:
                r = self.http.get(d["holders_http"][holder] + path, headers=self._headers("GET", path))
                r.raise_for_status()
                s = json.loads(crypto.open_sealed(self.keys["box_priv"], r.json()))
                shares.append((int(s["x"]), int(s["y"])))
                sources.append(holder)
            except Exception:
                continue
        if len(shares) < d["threshold"]:
            return {"granted": True, "readable": False, "reason": "not enough key shares reachable", "via": via}
        blob = None
        for holder in d["share_holders"]:
            path = f"/peer/blobs/{d['blob_id']}"
            try:
                r = self.http.get(d["holders_http"][holder] + path, headers=self._headers("GET", path))
                r.raise_for_status()
                blob = base64.b64decode(r.json()["data"])
                break
            except Exception:
                continue
        if blob is None:
            return {"granted": True, "readable": False, "reason": "ciphertext unreachable", "via": via}
        plaintext = crypto.decrypt_document(crypto.combine_shares(shares), blob,
                                            f"{record_id}|{d['version']}".encode())
        if sha256_hex(plaintext) != d["content_hash"]:
            return {"granted": True, "readable": False, "reason": "content hash mismatch", "via": via}
        return {"granted": True, "readable": True, "document": json.loads(plaintext), "origin": d["origin"],
                "key_shares_from": sources, "audit_height": d["audit_height"], "via": via,
                "elapsed_ms": int((time.time() - t0) * 1000)}
