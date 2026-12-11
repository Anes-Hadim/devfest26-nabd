"""The shared patient file index: a deterministic state machine replicated by Raft.

Raft guarantees every hospital applies the *same entries in the same order*.
This class guarantees that applying them gives the *same result* everywhere
(no clocks, no randomness, no I/O inside apply). Together: every surviving
hospital holds an identical, tamper-evident copy of who-wrote-what and
who-may-read-what, with no central authority.

The index holds NO clinical content: only ids, versions, hashes, blinded
identity keys, policies and decisions. Clinical content is encrypted
elsewhere (see node.py).

Entry (signed by the proposing organisation):
  {"entry_id": "...", "kind": "...", "org": "H-A", "author": {...}, "ts": "...",
   "body": {...}, "sig": "<ed25519 over the entry without sig>"}

Kinds:
  record.put       publish / correct a record version (owner only)
  record.resolve   owner picks the winning version of a disputed record
  access.request   ask to read a record; decision is computed here
  identity.link    attach blinded identifiers (match keys) to a global patient id
  identity.merge   humans decided two global ids are one person
  member.propose / member.approve   enrol a new participant by majority vote
  access.review    the record owner's privacy officer reviews an emergency (break-glass) read
"""
from __future__ import annotations

from nabd.gateway.crypto import verify
from nabd.shared.util import canonical, sha256_hex

PHYSICIAN_ROLES = ["er_physician", "ward_physician", "surgeon"]
BREAK_GLASS_ROLES = ["er_physician"]


class IndexState:
    def __init__(self, genesis: dict):
        self.network = genesis["network"]
        self.members: dict[str, dict] = {}
        for org, m in genesis["members"].items():
            self.members[org] = dict(m, status="active", approvals=[])
        self.head = sha256_hex(canonical(genesis))   # chain starts at the genesis hash
        self.height = 0
        self.log: list[dict] = []          # chain of entry summaries (no clinical data)
        self.seen: dict[str, dict] = {}    # entry_id -> result (idempotency)
        self.records: dict[str, dict] = {}
        self.decisions: dict[str, dict] = {}
        self.identities: dict[str, dict] = {}   # gpid -> {"match_keys": [], "records": [], "merged_into": None}
        self.match_index: dict[str, str] = {}   # match_key -> gpid
        self.disputes: list[dict] = []
        self.reviews: dict[str, dict] = {}      # request_id -> review of a break-glass read

    def __setstate__(self, state: dict) -> None:
        """Raft snapshots from before emergency reviews have no reviews field."""
        self.__dict__.update(state)
        self.__dict__.setdefault("reviews", {})

    # ------------------------------------------------------------- helpers
    def voters(self) -> list[str]:
        return sorted(o for o, m in self.members.items() if m.get("voting") and m["status"] == "active")

    def resolve_gpid(self, gpid: str) -> str:
        seen = set()
        while gpid in self.identities and self.identities[gpid].get("merged_into") and gpid not in seen:
            seen.add(gpid)
            gpid = self.identities[gpid]["merged_into"]
        return gpid

    @staticmethod
    def signing_bytes(entry: dict) -> bytes:
        return canonical({k: v for k, v in entry.items() if k != "sig"})

    # --------------------------------------------------------------- apply
    def apply(self, entry: dict) -> dict:
        eid = entry.get("entry_id")
        if eid in self.seen:                      # retry after an outage -> same answer, no duplicate
            return dict(self.seen[eid], duplicate=True)
        member = self.members.get(entry.get("org"))
        if not member or member["status"] != "active":
            result = {"status": "rejected", "reason": "unknown or inactive participant"}
        elif not verify(member["sign_pub"], self.signing_bytes(entry), entry.get("sig", "")):
            result = {"status": "rejected", "reason": "bad signature"}
        else:
            handler = getattr(self, "_" + entry["kind"].replace(".", "_"), None)
            result = handler(entry, member) if handler else {"status": "rejected", "reason": "unknown kind"}
        # Every entry, accepted or not, extends the hash chain: the audit trail
        # includes refused requests.
        self.height += 1
        prev = self.head
        self.head = sha256_hex(prev.encode() + canonical(entry))
        summary = {"height": self.height, "entry_id": eid, "kind": entry.get("kind"), "org": entry.get("org"),
                   "author": entry.get("author"), "ts": entry.get("ts"), "status": result["status"],
                   "reason": result.get("reason"), "prev": prev, "hash": self.head,
                   "target": entry.get("body", {}).get("record_id") or entry.get("body", {}).get("gpid")}
        self.log.append(summary)
        result = dict(result, height=self.height, hash=self.head)
        if eid:
            self.seen[eid] = result
        return result

    # ------------------------------------------------------------- records
    def _record_put(self, e, member):
        b, org = e["body"], e["org"]
        rid, v = b["record_id"], int(b["version"])
        if not member.get("voting"):
            allowed = member.get("scope", {}).get("put", [])
            if b.get("resource_type") not in allowed:
                return {"status": "rejected", "reason": f"{org} may only publish {allowed}"}
        meta = {k: b.get(k) for k in ("resource_type", "content_hash", "blob_id", "share_holders", "threshold",
                                       "policy", "summary", "parent_version")}
        meta.update(version=v, author=e.get("author"), org=org, ts=e.get("ts"))
        rec = self.records.get(rid)
        if rec is None:
            if v != 1:
                return {"status": "rejected", "reason": "first version must be 1"}
            gpid = self.resolve_gpid(b["gpid"])
            self.records[rid] = {"record_id": rid, "gpid": gpid, "owner": org, "current": 1,
                                 "versions": {"1": meta}, "candidates": []}
            self.identities.setdefault(gpid, {"match_keys": [], "records": [], "merged_into": None})
            self.identities[gpid]["records"].append(rid)
            return {"status": "accepted"}
        if org != rec["owner"]:
            return {"status": "rejected", "reason": f"only {rec['owner']} may correct this record"}
        if str(v) in rec["versions"] or any(c["version"] == v for c in rec["candidates"]):
            return {"status": "rejected", "reason": "version exists"}
        if b.get("parent_version") != rec["current"]:
            rec["candidates"].append(meta)        # keep both, a human/owner decides
            self.disputes.append({"type": "record", "record_id": rid, "current": rec["current"], "candidate": v})
            return {"status": "disputed", "reason": f"based on v{b.get('parent_version')}, current is v{rec['current']}"}
        rec["versions"][str(v)] = meta
        rec["current"] = v
        return {"status": "accepted"}

    def _record_resolve(self, e, member):
        rec = self.records.get(e["body"]["record_id"])
        if not rec or rec["owner"] != e["org"]:
            return {"status": "rejected", "reason": "only the owner resolves"}
        v = int(e["body"]["version"])
        if str(v) not in rec["versions"] and not any(c["version"] == v for c in rec["candidates"]):
            return {"status": "rejected", "reason": "unknown version"}
        # Retain the losing versions for history, even when the owner keeps
        # the current one. A resolved record no longer needs a decision.
        for candidate in rec["candidates"]:
            rec["versions"][str(candidate["version"])] = candidate
        rec["candidates"] = []
        rec["current"] = v
        self.disputes = [d for d in self.disputes if d.get("record_id") != rec["record_id"]]
        return {"status": "accepted"}

    # -------------------------------------------------------------- access
    def _access_request(self, e, member):
        b, org = e["body"], e["org"]
        rec = self.records.get(b["record_id"])
        decision = {"request_id": b["request_id"], "record_id": b["record_id"], "org": org,
                    "user": e.get("author"), "purpose": b.get("purpose"), "height": self.height + 1}
        if not rec:
            decision.update(granted=False, reason="unknown record")
        else:
            pol = rec["versions"][str(rec["current"])].get("policy") or {}
            role = (e.get("author") or {}).get("role")
            purpose = b.get("purpose")
            org_ok = org == rec["owner"] or org in pol.get("orgs", []) or "*" in pol.get("orgs", [])
            if purpose == "emergency" and member.get("voting") and role in BREAK_GLASS_ROLES:
                decision.update(granted=True, break_glass=True,
                                reason="emergency break-glass: allowed, flagged for review")
            elif not org_ok:
                decision.update(granted=False, reason=f"{org} is not a recipient of this record")
            elif role not in pol.get("roles", []):
                decision.update(granted=False, reason=f"role {role} not allowed")
            elif purpose not in pol.get("purposes", []):
                decision.update(granted=False, reason=f"purpose {purpose} not allowed")
            else:
                decision.update(granted=True, reason="policy match")
            decision["version"] = rec["current"]
        self.decisions[b["request_id"]] = decision
        return {"status": "granted" if decision["granted"] else "denied", "reason": decision["reason"],
                "version": decision.get("version")}

    def _access_review(self, e, member):
        """Break-glass reads are allowed at once but must be reviewed afterwards
        by the hospital whose patient data was read (the record owner)."""
        b, org = e["body"], e["org"]
        d = self.decisions.get(b.get("request_id"))
        if not d or not d.get("break_glass"):
            return {"status": "rejected", "reason": "not a break-glass access"}
        owner = self.records[d["record_id"]]["owner"]
        if org != owner:
            return {"status": "rejected", "reason": f"only {owner}, the record owner, reviews this access"}
        if (e.get("author") or {}).get("role") != "privacy_officer":
            return {"status": "rejected", "reason": "only a privacy officer reviews emergency access"}
        if b.get("request_id") in self.reviews:
            return {"status": "rejected", "reason": "already reviewed"}
        if b.get("verdict") not in ("justified", "not justified"):
            return {"status": "rejected", "reason": "verdict must be 'justified' or 'not justified'"}
        self.reviews[b["request_id"]] = {"verdict": b["verdict"], "note": b.get("note", ""),
                                         "by": e.get("author"), "org": org, "ts": e.get("ts")}
        return {"status": "accepted", "reason": f"break-glass access {b['verdict']}"}

    # ------------------------------------------------------------ identity
    def _identity_link(self, e, member):
        gpid = self.resolve_gpid(e["body"]["gpid"])
        ident = self.identities.setdefault(gpid, {"match_keys": [], "records": [], "merged_into": None})
        conflicts = []
        for mk in e["body"].get("match_keys", []):
            other = self.match_index.get(mk)
            if other and self.resolve_gpid(other) != gpid:
                conflicts.append(self.resolve_gpid(other))
                continue
            self.match_index[mk] = gpid
            if mk not in ident["match_keys"]:
                ident["match_keys"].append(mk)
        if conflicts:
            # Never merge automatically: two hospitals registered the same person
            # while partitioned. Flag it; humans confirm with identity.merge.
            self.disputes.append({"type": "identity", "gpids": sorted({gpid, *conflicts}), "by": e["org"]})
            return {"status": "disputed", "reason": f"same identifiers already linked to {sorted(set(conflicts))}"}
        return {"status": "accepted"}

    def _identity_merge(self, e, member):
        if not member.get("voting"):
            return {"status": "rejected", "reason": "only hospitals merge identities"}
        keep, merge = self.resolve_gpid(e["body"]["keep"]), self.resolve_gpid(e["body"]["merge"])
        if keep == merge or merge not in self.identities or keep not in self.identities:
            return {"status": "rejected", "reason": "invalid merge"}
        self.identities[merge]["merged_into"] = keep
        k = self.identities[keep]
        for mk in self.identities[merge]["match_keys"]:
            self.match_index[mk] = keep
            if mk not in k["match_keys"]:
                k["match_keys"].append(mk)
        k["records"] += self.identities[merge]["records"]
        for rid in self.identities[merge]["records"]:
            self.records[rid]["gpid"] = keep
        self.disputes = [d for d in self.disputes if not (d["type"] == "identity" and merge in d["gpids"])]
        return {"status": "accepted"}

    # ---------------------------------------------------------- membership
    def _member_propose(self, e, member):
        if not member.get("voting"):
            return {"status": "rejected", "reason": "only hospitals propose members"}
        b = e["body"]
        if b["org"] in self.members:
            return {"status": "rejected", "reason": "already a member"}
        self.members[b["org"]] = {"sign_pub": b["sign_pub"], "box_pub": b["box_pub"], "http": b.get("http"),
                                  "voting": bool(b.get("voting")), "scope": b.get("scope", {}),
                                  "name": b.get("name"), "status": "pending", "approvals": [e["org"]]}
        return self._maybe_activate(b["org"])

    def _member_approve(self, e, member):
        cand = self.members.get(e["body"]["org"])
        if not member.get("voting") or not cand or cand["status"] != "pending":
            return {"status": "rejected", "reason": "nothing to approve"}
        if e["org"] not in cand["approvals"]:
            cand["approvals"].append(e["org"])
        return self._maybe_activate(e["body"]["org"])

    def _maybe_activate(self, org):
        cand = self.members[org]
        if len(cand["approvals"]) * 2 > len(self.voters()):
            cand["status"] = "active"
            return {"status": "accepted", "reason": "majority approved, member active"}
        return {"status": "accepted", "reason": f"{len(cand['approvals'])} approval(s), waiting for majority"}
