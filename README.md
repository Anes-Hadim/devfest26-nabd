# Nabd (نبض): a hospital that keeps working offline

**DevFest Algiers 2026 · Resilient Hospital Infrastructure track**

When the network, a department or a whole hospital goes down, Algerian hospitals fall back to paper and phone calls, and records stop following the patient. Nabd keeps every department of a hospital working on its own. Hospitals share patient files as equal peers with no central server, and no one can read a shared record without first leaving an audit entry that every hospital holds.

> Solution document: _link_ · Video: _link_ · Synthetic data only, never real patients.

## Architecture

```
 Hospital A ───────────────────────────────────────────────────────────────┐
 │ admission  ward  lab  pharmacy  surgery  radiology   (one process + one  │
 │     └──────── pull-based gossip of FHIR events ────────┘    SQLite each)  │
 │                         │ (LAN)                                          │
 │                  gateway A: Raft node · encrypted blobs · key share      │
 └─────────────────────────┼────────────────────────────────────────────────┘
          Raft (majority)  │   signed peer HTTP
          gateway B ───────┼─────── gateway C
          clinics / labs / pharmacies = non-voting participants (scoped)
```

* **Inside a hospital** ([docs/TEAM-CORE.md](docs/TEAM-CORE.md)). Every department runs the same program with its own database. Each operation has a safety class (APPEND, OWNER, ESCROW or HOLD) that decides what may happen during an outage. Beds, operating-room slots and drug stock use escrow quotas, so the same unit can never be booked twice, even offline.
* **Between hospitals** ([docs/TEAM-DISTRIBUTED.md](docs/TEAM-DISTRIBUTED.md)). Raft replicates a signed, hash-chained index of the shared patient file. Each document is AES-encrypted and its key is split 2-of-3 across hospitals with Shamir's scheme. A hospital releases its share only after the access request has been committed to the index.

## Quick start (Linux / macOS, Python 3.11+, no Docker needed)

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python scripts/nabd.py demo           # wipe data, start 3 hospitals (11 departments + 3 gateways), run the full journey
                                      # repeatable: run it as many times as you like
python -m pytest                      # invariants: escrow, ownership, idempotency, consensus state, crypto
python scripts/nabd.py stop           # or: reset (wipe data, keep keys)
```

API docs for any running node are at `http://127.0.0.1:<port>/docs`. Ports: H-A departments are 8101–8106, H-B 8111–8113, H-C 8121–8122, and gateways 8201–8203 (Raft on 9201–9203).

## Failure controls (used by the demo and the future chaos panel)

| Command | Simulates |
|---|---|
| `nabd.py isolate H-A/ward` / `reconnect H-A/ward` | a department cut from the hospital LAN |
| `nabd.py isolate gw:H-A` / `reconnect gw:H-A` | hospital A cut from the other hospitals (keeps working locally) |
| `nabd.py kill gw:H-A` / `start gw:H-A` | hospital A's gateway crashes / restarts |
| `nabd.py cut <svc>` / `restore <svc>` | a machine freezes (SIGSTOP / SIGCONT) |

## Recovery measurements

Every demo run appends one line per failure scenario to `data/metrics.jsonl` and writes `data/recovery-report.md`: the failure simulated, what stayed available, what was held and how long recovery took. Typical values on a laptop: department reconnect about 0.6 s, majority commit of a referral about 2.4 s, read with the origin hospital crashed about 0.3 s, outbox drained 2 to 5 s after a hospital reconnects.

## Peer enrollment

There is no central registry. Every change of membership is a signed entry in the shared index, approved by a majority of voting hospitals.

**Clinics, independent labs and pharmacies (secondary participants).** They don't vote, don't store the index and hold no key shares. They use the light client in `nabd/learner/client.py`, which signs its own entries and submits them through any hospital, falling back to the next one.

```bash
python scripts/enroll.py keys PH-Y                     # on the pharmacy's PC: key pair, prints the PUBLIC part
python scripts/enroll.py propose PH-Y --via H-A --name "Pharmacie Y" --put MedicationDispense
python scripts/enroll.py approve PH-Y --via H-B        # 2 of 3 hospitals approved: active
python scripts/enroll.py status                        # members and their status, as every hospital sees it
```

`--put` is the scope: the only resource types the participant may publish. Reads are decided per record by the record's policy (organizations, roles, purposes). A secondary participant can never use emergency break-glass access. Before enrollment, its entries are refused at the gateway and never reach the log.

**A new voting hospital.** Each hospital runs `scripts/genesis.py` on its own machine, so private keys never leave it. The founding hospitals then exchange public keys and agree on the combined `config/genesis.json`. To add a hospital later, the hospitals vote with `member.propose` / `member.approve`, then restart their Raft nodes with the new partner list, one at a time. That is a planned maintenance operation. The prototype runs PySyncObj with dynamic membership change switched off.

## Repository layout

```
nabd/shared/catalog.py   the operations catalog: event types, safety classes, roles, read scopes
nabd/shared/events.py    the event envelope (FHIR R4 resource + provenance)
nabd/shared/hlc.py       hybrid logical clock
nabd/core/               department node: store (log + projection + escrow), rules, HTTP API
nabd/gateway/            peer gateway: state (index state machine), ledger (Raft), crypto, node, HTTP API
nabd/learner/            light client for clinics / labs / pharmacies (non-voting, no key shares)
scripts/                 genesis.py (keys + network), enroll.py (vote in a participant), nabd.py (process control), demo_journey.py
config/                  hospital topologies + genesis.json (public keys)
fixtures/users.json      synthetic staff accounts (one per role)
tests/                   unit tests, no network needed
```

## Status

| Part | State |
|---|---|
| Hospital core: schema, replication, escrow, ownership, RBAC, audit | ✅ skeleton working and tested |
| Peer network: Raft index, encrypted sharing, access control, isolation, reconciliation | ✅ skeleton working and tested |
| Secondary participants (enrollment by vote, scoped access) + receiving-side referral import + recovery metrics | ✅ in the demo |
| Staff UI (FR/AR) + mission-control dashboard | ⏳ team C/D |
| Privacy & security audit, solution document, video | ⏳ |
| Docker Compose deployment, backup/restore scripts | ⏳ |

## Credits and license

Open-source dependencies: FastAPI, Uvicorn, httpx, Pydantic, cryptography, PySyncObj. MIT license (see `LICENSE`). Data model based on HL7 FHIR R4. AI assistance was used for drafting code; all design decisions are explained and owned by the team.
