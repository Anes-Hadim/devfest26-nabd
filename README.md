# Nabd (نبض): a hospital that keeps working offline

**DevFest Algiers 2026 · Resilient Hospital Infrastructure track**

When the network, a department or a whole hospital goes down, Algerian hospitals fall back to paper and phone calls, and records stop following the patient. Nabd keeps every department of a hospital working on its own. Hospitals share patient files as equal peers with no central server, and no one can read a shared record without first leaving an audit entry that every hospital holds.

> Solution document: _link_ · Video: _link_ · Synthetic data only, never real patients.

## Architecture

![Nabd architecture: six department programs per hospital, a gateway per hospital, three hospitals agreeing by majority, pharmacies and clinics as light clients](docs/architecture.svg)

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
| `nabd.py rebuild H-A/ward` | a department PC is destroyed: its database is moved away, it restarts empty and copies everything back from the other departments (prints the time taken and the matching fingerprint) |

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

**Founding hospitals.** Each hospital makes its own keys on its own machine, so private keys never leave it:

```bash
python scripts/genesis.py --only H-A          # at CHU A: private keys stay in data/keys/H-A.json
# send config/members/H-A.public.json to the other hospitals (it holds no secret)
python scripts/genesis.py --combine config/members/*.public.json   # same command at every hospital
```

`--combine` prints a **genesis fingerprint**. The directors read it to each other over the phone: if one character differs, someone received a tampered file. It refuses a network with fewer than 3 voting hospitals, so that one can fail and a majority remains. (`python scripts/genesis.py` with no option does all of this on one machine, for the demo.)

**A new voting hospital later.** The hospitals vote with `member.propose` / `member.approve`, then restart their Raft nodes with the new partner list, one at a time. That is a planned maintenance operation; the prototype runs PySyncObj with dynamic membership change switched off.

## Backup and restore

```bash
python scripts/backup.py backup H-A                        # consistent copy of every database of hospital A, while it runs
python scripts/backup.py verify backups/H-A-<time>          # checksums against the manifest
python scripts/nabd.py stop H-A
python scripts/backup.py restore H-A backups/H-A-<time>     # refuses if A is running or the backup was altered
python scripts/nabd.py start H-A                            # the shared log is copied back from B and C
python scripts/backup.py drill H-A                          # all of the above, with A's disk deleted, timed
```

- **Included:** each department's database and the gateway's database (encrypted copies, this hospital's key pieces, the outbox).
- **Not included, on purpose:**
  - the shared log, which every other hospital holds and copies back on restart;
  - private keys, which go on a separate offline medium.
- **Drill result on a laptop:** the hospital is back in service 2 to 6 s after its disk was deleted. It has caught up to its peers' shared-log height, including entries written while it was down, and every department has the same number of events as at backup time.
- **Rules for a pilot:**
  - back up every hour to an encrypted disk;
  - restore one hospital at a time, while the others hold a majority;
  - the recovery point is the backup interval.

## Troubleshooting

| Symptom | Likely cause | What to do |
|---|---|---|
| Demo fails at step 0 with `409 pool exists` | Data left by an earlier run | `python scripts/nabd.py demo` (it resets first) or `nabd.py reset` |
| A service shows `stopped` in `nabd.py status` | Crashed or port taken | Read `data/logs/<service>.log`; `lsof -i :<port>`; `nabd.py start <service>` |
| `/access` answers 503 "cannot reach a majority" | Fewer than 2 of 3 hospitals reachable | Expected: no shared read without a confirmed authorisation. Local work continues; reconnect or restart a gateway |
| `outbox_pending` stays above 0 in `/status` | Hospital isolated, or peers down | `nabd.py reconnect gw:H-A`; the outbox drains with the same ids, so there are no duplicates |
| A gateway never becomes leader or follower | Different `NABD_RAFT_SECRET` or a different `genesis.json` on that node | Every hospital needs the same secret and the same genesis file |
| A department shows `stale: true` on a record | Its owning department is unreachable | Expected: the copy is labelled with its age; it refreshes when the owner is back |
| Two patients flagged in `/index/disputes` | Same person registered at two sites while cut off | An admission officer checks and merges with `/identity/merge`; it is never automatic |
| Restore refused: "is running" | The hospital is still up | `nabd.py stop H-A` first |
| Restore refused: "corrupted or modified" | The backup does not match its manifest | Use an older backup; investigate the storage |

## API for the UI

Every endpoint the UI uses, with the role allowed and a real example response: [docs/API.md](docs/API.md).

## Security

The privacy and security audit is in [docs/SECURITY-AUDIT.md](docs/SECURITY-AUDIT.md). For every component and data flow it gives the data touched, who can access it, the main risks, the controls, how each control was tested, and the remaining risk.

## Repository layout

```
nabd/shared/catalog.py   the operations catalog: event types, safety classes, roles, read scopes
nabd/shared/events.py    the event envelope (FHIR R4 resource + provenance)
nabd/shared/hlc.py       hybrid logical clock
nabd/core/               department node: store (log + projection + escrow), rules, HTTP API
nabd/gateway/            peer gateway: state (index state machine), ledger (Raft), crypto, node, HTTP API
nabd/learner/            light client for clinics / labs / pharmacies (non-voting, no key shares)
scripts/                 genesis.py (keys + network), enroll.py (vote in a participant), backup.py (backup, restore, drill), nabd.py (process control), demo_journey.py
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
| Backup/restore with drill, troubleshooting, security audit (peer network part) | ✅ |
| Break-glass review, per-hospital key generation, architecture diagram, frozen API for the UI | ✅ |
| Docker Compose deployment | ⏳ optional |

## Credits and license

Open-source dependencies: FastAPI, Uvicorn, httpx, Pydantic, cryptography, PySyncObj. MIT license (see `LICENSE`). Data model based on HL7 FHIR R4. AI assistance was used for drafting code; all design decisions are explained and owned by the team.
