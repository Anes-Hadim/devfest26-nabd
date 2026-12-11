# Team 2: Distributed layer (schema + skeleton)

This part covers the **25% criterion**: *"how independent hospitals reach consensus on the shared patient file, protect agreed data, and handle isolation, site failure and recovery"*. It also carries much of the "deployment readiness" score.

## 1. What is built and tested

| Piece | File | Status |
|---|---|---|
| Index state machine: records, versions, access decisions, identities, membership | `nabd/gateway/state.py` | ✅ |
| Raft replication (PySyncObj), journal + snapshot on disk | `nabd/gateway/ledger.py` | ✅ |
| Ed25519 signatures and AES-GCM (PyCA), sealed boxes (libsodium), Shamir 2-of-3 (pycryptodome) | `nabd/gateway/crypto.py` | ✅ |
| Gateway logic: publish, access, share release, outbox, bridge, isolation | `nabd/gateway/node.py` | ✅ |
| HTTP API: staff, signed peer-to-peer, enrollment, learners, admin | `nabd/gateway/app.py` | ✅ |
| Genesis (keys + founding members) | `scripts/genesis.py` | ✅ |
| Unit tests (determinism, forgery, replay, policy, disputes, enrollment, crypto) | `tests/test_distributed.py` | ✅ |
| End-to-end: referral, denial, crash, isolation, reconciliation | `scripts/demo_journey.py`, steps 4–10 | ✅ |

## 2. The brief's questions, answered

| The brief asks | Our answer | Where |
|---|---|---|
| Who participates in consensus? | Voting hospitals listed in `genesis.json`. Clinics, labs and pharmacies are non-voting with a `scope` | `state.py`, `genesis.py` |
| How are updates accepted and ordered? | Raft orders signed entries. Each node re-checks the signature, ownership and version | `ledger.py`, `state.apply` |
| When is an update final? | When a majority of voting hospitals (2 of 3) has committed it | `IndexLedger.propose` |
| Without a central authority? | There is no CA and no central server. Raft's leader is elected, changes on failure, and cannot forge entries (they are signed by their author) | `ledger.py` |
| Linking records to the right patient | A global patient id plus **blinded match keys** (HMAC of the NIN). The same NIN gives the same key at every hospital, but the raw number is never shared | `gpid_for`, `identity.link` |
| What stays local, what is shared | Everything stays in the departments. Only documents explicitly referred are shared, encrypted, with a minimal `Patient` | `_bridge_referral` |
| Who may propose / read / correct | The owner proposes and corrects (`record.put`). Readers are defined by `policy {orgs, roles, purposes}`. Learners publish only within their scope | `_record_put`, `_access_request` |
| Origin, author, version preserved | Every version keeps `org`, `author`, `ts` and `content_hash`, and readers receive `provenance` | `state.records` |
| Survives a single-site failure | Ciphertext is on every hospital and the key is split 2-of-3, so any 2 hospitals can serve a record (demo step 7) | `publish`, `access` |
| Isolation | The index becomes a read-only frozen copy, and agreement-needing work goes to the durable **outbox** | `set_isolated`, `OfflineLedger` |
| Reconnection | Raft catches up from its journal. The outbox replays **with the same entry ids**, so duplicates are ignored | `retry_outbox`, `state.seen` |
| Disputed identities/updates | Flagged, never auto-merged. A human confirms with `identity.merge`; the owner picks a version with `record.resolve` | `_identity_link`, `_record_put` |
| Unauthorized request denied + audit | The decision is computed *inside consensus*, so a denial is itself an audit entry (demo step 6) | `_access_request` |
| Shared identity/key service as a single point of failure? | There is none: each hospital holds its own keys, and the genesis file is public and replicated | `genesis.py` |

## 3. Design decisions, and why

**Raft (crash-fault tolerant) rather than a blockchain or BFT.** Hospitals are accountable public institutions, not anonymous adversaries. The realistic threats are crashes, power cuts and network partitions, and Raft handles all three with three nodes. Misbehaviour is made *detectable* instead: every entry is signed by its author and chained by hash, and every hospital re-validates it. We use PySyncObj because hand-written Raft is the classic way to lose a hackathon demo. Upgrade path, to put in "trade-offs": CometBFT (BFT) if the threat model includes a compromised hospital.

**The index holds no clinical data.** Raft replicates only ids, versions, hashes, blinded keys, policies and decisions. Clinical content travels only as ciphertext. A peer that stores a blob cannot read it.

**"The audit is the key."** To read a record, the requester first commits an `access.request`. Each share holder releases its share only after seeing that request committed *and granted* in its own copy of the index. Reading without leaving an audit trail is therefore impossible, and no single hospital can decrypt alone. This is the strongest line for the Safety criterion.

**A deterministic state machine.** `IndexState.apply` uses no clocks, no randomness and no I/O, so every hospital computes identical results (tested: same entries give the same head hash). This is why disputes, decisions and memberships can be decided "by the network" with no authority.

**Break-glass.** An ER physician with `purpose=emergency` is allowed in and flagged for review. Real hospitals need this, judges recognise it, and it shows you understood the human problem.

**Enrollment by majority vote.** A new hospital is proposed by one member and activated when a majority approves (`member.propose` / `member.approve`). This answers "peer enrollment" without a central registry.

## 4. What to add next (ordered by judging impact)

**Must have before the demo**
1. ✅ DONE (`POST /referrals/{id}/accept`, `Gateway.accept_referral`). **Receiving-side import.** When CHU B's admissions officer opens a referral, create a local `Patient` and `Encounter` in B's admission department from the Bundle (keep `meta.source` = origin). This closes the end-to-end journey the brief suggests ("through the receiving hospital's admissions desk").
2. **Docker Compose with real partitions.** One container per department and gateway, with failures done by `docker network disconnect`. Keep `nabd.py` as the no-Docker fallback (it works on the team's Macs).
3. ✅ DONE (`metric()` in demo_journey.py). **Recovery timings written to a file** (`data/metrics.jsonl`). The brief requires you to "document … how long recovery took".
4. **Backups:** stop a gateway, copy `data/<org>/gateway/`, then restore it and show catch-up.

**Strong extras**

5. **Corrections flow.** The lab amends a result; the core emits a share-update request, and the gateway publishes v2 with `parent_version=1`. Show that a stale correction ends up `disputed`.
6. ✅ DONE (`nabd/learner/client.py`, `scripts/enroll.py`, demo step 7). **Learner client.** A small script where LAB-X signs a `record.put` and posts it to *any* hospital's `/learner/entries` (no single entry point).
7. **mTLS between gateways**, using the keys already in genesis.
8. **Key rotation and match-secret rotation.** Document them at least, as residual risk.
9. **Re-sharing** when a member joins or leaves (new Shamir split), and turning on dynamic Raft membership (PySyncObj supports `addNodeToCluster`) for newly voting members.

## 5. Variations you can choose

| Variation | Benefit | Cost / when |
|---|---|---|
| Reed–Solomon erasure coding instead of full ciphertext copies | storage ÷ n at scale | more code; mention for 50+ hospitals |
| Regional clusters (one Raft group per wilaya, linked) | scales beyond about 7 voting nodes per group | cross-group referrals need a bridge |
| Proxy re-encryption instead of Shamir shares | fewer round-trips | less standard; harder to explain |
| Ministry as a non-voting observer | supervision without control | keeps "no central authority" honest |
| etcd/raft (Go) or hashicorp/raft | production-grade | a language switch; not now |

## 6. Known limits (say them before the judges do)

- Raft tolerates crashes, not a malicious hospital (signatures make tampering detectable, not impossible).
- Raft traffic is encrypted with one cluster secret (`NABD_RAFT_SECRET`) shared by all hospitals; it must be changed at installation and rotated if a site leaks it.
- The network-wide match secret is shared by all members; leaking it would let someone test whether a known NIN is in the network. It needs a rotation procedure.
- With 3 hospitals, losing 2 stops new agreement. Local work and local reads continue, and new shared reads wait. That is the deliberate safety choice: no authorization is ever confirmed without a majority.
- `genesis.json` membership changes are recorded in the index, but Raft voters are static in this skeleton.
- A secondary participant states its staff member's role itself (signed by the organization's key). The network trusts the organization, not the individual pharmacist. A pilot would give each participant per-user keys or attach the role to its enrollment scope.
- The index stores a short label per record in clear text (`summary`). The bridge writes a neutral label ("Referral from H-A to H-B") and keeps the clinical reason inside the encrypted bundle. Anyone calling `/publish` directly must do the same.
