# Nabd (نبض): a hospital that keeps working offline

**DevFest Algiers 2026 · Resilient Hospital Infrastructure track**

When the network, a department or a whole hospital goes down, Algerian hospitals fall back to paper and phone calls, and records stop following the patient. Nabd keeps every department of a hospital working on its own. Hospitals share patient files as equal peers with no central server, and no one can read a shared record without first leaving an audit entry that every hospital holds.

> Solution document: [PDF](docs/solution/Nabd-solution.pdf) (4 pages) · [editable Word / Google Docs version](docs/solution/Nabd-solution.docx) · [Video, 4:38](docs/video/nabd-video.mp4) ([narration](docs/video/narration.md)) · Synthetic data only, never real patients.

## Architecture

![Nabd architecture: seven department programs at CHU A (including maternity), a gateway per hospital, three hospitals agreeing by majority, pharmacies and clinics as light clients](docs/architecture.svg)

* **How the whole system works**, feature by feature, with system-design diagrams (Mermaid): [docs/SYSTEM.md](docs/SYSTEM.md). Start here.
* **What the hospital does, who does it, how work passes between people, and our assumptions:** [docs/OPERATIONS.md](docs/OPERATIONS.md) (49 operations across 7 departments and administration, generated from the code).
* **Running it in a real hospital** (measured equipment needs, single points of failure, training, who decides what, limits and their owners): [docs/PILOT.md](docs/PILOT.md).
* **Inside a hospital** ([docs/TEAM-CORE.md](docs/TEAM-CORE.md)). Every department runs the same program with its own database. Each operation has a safety class (APPEND, OWNER, ESCROW or HOLD) that decides what may happen during an outage. Beds, operating-room slots and drug stock use escrow quotas, so the same unit can never be booked twice, even offline.
* **Between hospitals** ([docs/TEAM-DISTRIBUTED.md](docs/TEAM-DISTRIBUTED.md)). Raft replicates a signed, hash-chained index of the shared patient file. Each document is AES-encrypted and its key is split 2-of-3 across hospitals with Shamir's scheme. A hospital releases its share only after the access request has been committed to the index.

## Quick start (Linux / macOS, Python 3.11+, no Docker needed)

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python scripts/nabd.py demo           # wipe data, start 3 hospitals (13 departments + 3 gateways), run the full journey (16 steps, 96 checks)
                                      # repeatable: run it as many times as you like
python -m pytest                      # 48 tests: escrow, ownership, idempotency, consensus state, crypto, login
python scripts/control.py             # mission control on 127.0.0.1:8300 (lets the dashboard press the failure buttons)
python scripts/nabd.py stop           # or: reset (wipe data, keep keys)
```

Staff interface (French / Arabic), Node 20+, built once:

```bash
cd ui && npm install && npm run build && cd ..   # static site in ui/out, no Internet needed afterwards
python scripts/nabd.py demo                      # each department PC now serves it: http://127.0.0.1:8101 (admission),
                                                 # 8103 (lab), 8111 (H-B admission)... sample accounts on the login page, password nabd-demo
```

For UI development, `cd ui && npm run dev` serves it on http://localhost:3000 with a PC switcher on the login page.

To populate the UI with synthetic records and keep existing data, run these commands from the repository root with the virtual environment active.

```bash
python scripts/nabd.py start
python scripts/seed.py
```

The seed uses the local demo accounts and adds 35 patients across three hospitals, along with visits, orders, beds, stock and referrals. Running it again skips previously submitted commands, including records you have since edited. The separate `nabd.py demo` command resets the databases and runs outage scenarios.

For the full UI walkthrough, run `python scripts/seed.py --scenarios` against the local demo network. This includes the base seed. On its first run it briefly isolates the H-A gateway while H-A and H-C register the same synthetic patient, then reconnects it and measures recovery. It leaves an identity dispute and a record version dispute open. A rerun skips decisions you have already made.

* Sign in as `H-A-admission_officer` for the conflicts, a local duplicate, overdue paperwork, a received transfer, activity counts and a pending non-voting pharmacy application.
* Sign in as `H-A-er_physician` and search for Manel Belkacem to see a patient file with a bed, orders, results, observations, notes and medication history.
* Sign in as `H-A-privacy_officer` to see one pending and one reviewed emergency access. Both use synthetic referrals.

API docs for any running node are at `http://127.0.0.1:<port>/docs`. Ports: H-A departments are 8101–8107 (admission, ward, lab, pharmacy, surgery, radiology, maternity), H-B 8111–8114 (admission, ward, lab, surgery), H-C 8121–8122, and gateways 8201–8203 (Raft on 9201–9203).

### Or with Docker: the whole network, one machine per department

```bash
docker compose up -d --build          # 13 department PCs + 3 gateways + mission control (16 containers)
open http://127.0.0.1:8101            # CHU A admission; every department container serves the staff interface
open http://127.0.0.1:8101/demo/      # live network monitor + failure buttons (admin key: admin-dev)
docker compose run --rm demo          # the same 16-step journey, outages included, inside the network
docker compose down -v                # stop and wipe everything (keys included)
```

Each hospital has its own network (`nabd-lan-h-a`, `-h-b`, `-h-c`) with its departments and its gateway; only the three gateways share `nabd-wan`. A department of CHU A cannot even resolve a CHU B machine: everything between hospitals goes through the gateways, as on real sites. Each hospital's data and private keys live on its own volume. Under Docker the failure buttons act on containers (`kill`, `pause`, `stop`/`start`; isolation is the node's own network switch). The backup drill runs only without Docker. Same ports as above, published on 127.0.0.1 only.

**Configuration.** One file per hospital, `config/<hospital>.json`: its departments and their addresses, how it is organised (below), its gateway, the LAN token, the session secret, the time after which a copy is shown as stale, `civil_status_birth_days` (5, or 20 for a hospital in a southern wilaya) and `public_holidays` (the year's religious holidays, which move each year; fixed national holidays are built in). The network of hospitals is `config/genesis.json` (public keys only, see Peer enrollment). Environment variables override the secrets: `NABD_LAN_TOKEN`, `NABD_SESSION_SECRET`, `NABD_ADMIN_TOKEN`, `NABD_ALLOW_DEMO_TOKENS`, `NABD_RAFT_SECRET`.

**Each hospital its own organisation.** No two hospitals are organised the same way, so the optional `organisation` block of `config/<hospital>.json` describes this one, with no code change. EHS C in the demo has no laboratory department: its lab staff work at the emergency PC, and lab orders go there.

```json
"organisation": {
  "labels":  {"admission": {"fr": "Urgences et laboratoire", "ar": "الاستعجالات والمخبر"}},
  "roles":   {"lab_technician": "admission", "lab_biologist": "admission"},
  "grant":   {"triage.recorded": ["midwife"]},
  "revoke":  {"blood.requested": ["er_physician"]},
  "routing": {"lab.ordered": "admission", "blood.requested": "admission"}
}
```

`labels` names the departments on screen; `roles` says where a role works; `grant` and `revoke` change who may perform an operation; `routing` says which department receives an order. What a hospital cannot change: the safety class of an operation (always allowed, owner decides, reserved quota, held), and who performs result validation, consent and refusal, death certificates and blood issue (law and the two-person rule). A wrong file stops the PC at start-up with the reason. All PCs of a hospital read the same file; each shows its fingerprint in `/status`, and the network monitor flags a PC that differs.

**Synthetic fixtures.** `fixtures/users.json` holds one synthetic staff account per role and hospital (36 accounts, password `nabd-demo`). The demo creates synthetic patients (Karim Benali, Samira Haddad, Meriem Bouzid and her newborn) with made-up national ID numbers. No real patient data is used anywhere.

**Normal operation, outage, recovery.** Normal operation is the demo journey (steps 1–5b, 13–15). Outages: the commands in the next section, or the mission-control buttons. Recovery: reconnecting is automatic; a destroyed PC is rebuilt with `nabd.py rebuild`; lost disks are restored with `scripts/backup.py` (see Backup and restore).

## Failure controls (used by the demo and the mission-control dashboard)

The dashboard calls the same commands through `scripts/control.py` (see [docs/API.md](docs/API.md#4-mission-control-helper-port-8300-demo-machine-only)).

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

## Staff login (offline)

Staff log in on any department PC with a user name and password; there is no outside identity provider. Passwords are stored as scrypt hashes. The session is signed with the hospital's secret, so every department PC and the gateway of that hospital accept it without asking a server, even when the LAN is cut. Other hospitals refuse it. Five wrong passwords lock the account on that PC for 60 seconds.

```bash
python scripts/accounts.py list                                         # who has a password
python scripts/accounts.py add H-A H-A-nurse-2 "Lina (ward nurse)" ward_nurse
python scripts/accounts.py passwd H-A-er_nurse
```

Demo accounts: the user name is the `user_id` in `fixtures/users.json` (for example `H-A-er_nurse`), and the password is `nabd-demo`. **At installation:** set your own `session_secret` in `config/<hospital>.json` (or `NABD_SESSION_SECRET`), give every account a real password, and set `NABD_ALLOW_DEMO_TOKENS=0` so the fixed demo tokens stop working.

## Scaling to more hospitals

Today every voting hospital votes on every line of the shared log and holds a key piece of every shared record. That is right for 3 to 7 hospitals, not for 100. The plan for a national rollout, and what already exists for it:

* **A voting group of 5 to 7 hospitals per health region** (for example the CHUs and EHSs of neighbouring wilayas). Five voters survive two failures, seven survive three. A commit waits for the fastest majority, so adding voters beyond that buys little safety and costs time.
* **The other hospitals of the region join as non-voting members.** This is the mechanism clinics, labs and pharmacies already use (`nabd/learner/`, voted in by the majority, with a scope). They publish and read shared records. They do not vote and hold no key pieces. They remain fully independent for their own work: their departments and records never depend on the group.
* **Cost per record does not grow with the number of hospitals.** A record is one encrypted copy plus one key piece per voter, and the key needs a majority of voters. The shared log holds only short index lines (who shared what, who read it), never medical data. Everyday hospital work never leaves the hospital, so the group's load is driven by referrals and reads.
* **Between regions** (a referral from Oran to Algiers), the sending hospital is enrolled as a non-voting member of the destination region's group and publishes there. This is the same code path as a learner. It is designed, not built.
* **What a new site configures:** `config/<hospital>.json` (departments and addresses), its staff accounts, and its keys (`genesis.py --only`). Everything else is the same installation. Records are HL7 FHIR R4, so an existing hospital system that speaks FHIR can publish through the gateway.

## Staff interface

One screen per job, in French or Arabic, built to work with no Internet (fonts and code are bundled, no CDN).

| Screen | For | What it does |
|---|---|---|
| À faire | every clinical role | What this department must do now, late items first. Each row has one button that performs its next step, already filled in for that patient and order. |
| Nouvelle saisie (key N) | every role that records | The 43 operations staff perform, grouped and searchable. Only lists what this role may do on this PC; refusals from the server are shown in plain words. |
| Patients, dossier | clinical roles, admission | Patient file; every line says which department it comes from and how old the copy is. Admission also sees possible duplicates (same NIN, or same name and birth date) and merges them; the merged record points to the kept one, nothing is erased. |
| Lits et stock | every role that handles beds or stock | Beds, operating-room slots and stock, and which department controls each. |
| Entre hôpitaux | admission, clinicians | Incoming transfers (accept in one click), reading a shared record with its proof of origin, emergency (break-glass) reads. |
| Chevet (tablet) | nurses, midwives, physicians | Vitals and notes at the bedside; entries queue on the tablet when Wi-Fi drops and are sent in order. |
| Recherche réseau | admission, clinicians | Look up a network patient number: which hospitals hold records for this person, and open them with a purpose. |
| Conflits | admission, physicians, manager | Possible same-person identities between hospitals, and records with two competing versions: a person decides. |
| Membres | manager, admission, privacy officer | Hospitals and secondary participants of the network, enrollment votes. |
| Mission | manager (everyone in demo) | Live activity of every department and gateway. |
| Accès d'urgence | privacy officer | Review of emergency reads of this hospital's records; the verdict goes into the shared log. |
| Activité | manager, admission | Counts only, no patient names. |
| Réseau | everyone | This PC's links, the hospitals' agreement state, measured failure scenarios. |
| Guide | everyone | Two-minute guide, tailored to the role. |
| Démonstration | demo machine | The failure scenarios as buttons, each with what to watch on screen (needs `scripts/control.py`). |

Build for a hospital install with `NEXT_PUBLIC_NABD_DEMO=off npm run build` (hides the sample accounts and the demonstration screen); the static site is in `ui/out`.

## API for the UI

Every endpoint the UI uses, with the role allowed and a real example response: [docs/API.md](docs/API.md).

## Explainers for the team and the judges

* [docs/SYSTEM.md](docs/SYSTEM.md): the whole system, feature by feature, with diagrams. The reference document.
* [docs/course.html](docs/course.html): the whole system in 9 animated lessons, following one patient.
* [docs/hospital-core.html](docs/hospital-core.html): a deeper look inside one hospital.
* [docs/problem-research.html](docs/problem-research.html): the problem tree, the problem statement, and existing approaches compared.

## Security

The privacy and security audit is in [docs/SECURITY-AUDIT.md](docs/SECURITY-AUDIT.md). For every component and data flow it gives the data touched, who can access it, the main risks, the controls, how each control was tested, and the remaining risk.

## Repository layout

```
nabd/shared/catalog.py   the operations catalog: event types, safety classes, roles, read scopes
nabd/shared/events.py    the event envelope (FHIR R4 resource + provenance)
nabd/shared/hlc.py       hybrid logical clock
nabd/shared/auth.py      offline login: scrypt passwords, signed sessions, lockout
nabd/core/               department node: store (log + projection + escrow), rules, worklists, HTTP API
nabd/gateway/            peer gateway: state (index state machine), ledger (Raft), crypto, node, HTTP API
nabd/learner/            light client for clinics / labs / pharmacies (non-voting, no key shares)
scripts/                 genesis.py (keys + network), enroll.py (vote in a participant), backup.py (backup, restore, drill),
                         accounts.py (staff accounts), nabd.py (process control), control.py (mission control), demo_journey.py
config/                  hospital topologies + genesis.json (public keys)
fixtures/users.json      synthetic staff accounts (one per role), scrypt hashes of the demo password
tests/                   unit tests, no network needed
```

## Status

| Part | State |
|---|---|
| Hospital core: schema, replication, escrow, ownership, RBAC, audit | ✅ skeleton working and tested |
| Peer network: Raft index, encrypted sharing, access control, isolation, reconciliation | ✅ skeleton working and tested |
| Secondary participants (enrollment by vote, scoped access) + receiving-side referral import + recovery metrics | ✅ in the demo |
| Offline login, worklists and order status, discharge that frees the bed, handover notes, specimen and imaging status | ✅ in the demo |
| Mission-control helper (failure buttons for the dashboard), security audit for one hospital, scaling plan | ✅ |
| Maternity, blood bank, transport between hospitals, consent, administration (cover, discharge letter, birth and death declarations with legal deadlines, activity report) | ✅ in the demo |
| Operations, handoffs and assumptions ([docs/OPERATIONS.md](docs/OPERATIONS.md)); equipment, training, governance and limits ([docs/PILOT.md](docs/PILOT.md)) | ✅ |
| Legal rules checked by the team: consent and refusal (Law 18-11 art. 343–344), birth deadline counting (Ordonnance 70-20 art. 61 as amended by Law 14-08) | ✅ enforced and tested |
| Clean install from a fresh clone, following only this README (venv, install, demo, tests) | ✅ passed on macOS, 2026-12-11; to repeat on Linux and Windows by a teammate |
| Staff UI (FR/AR) + mission-control dashboard | ✅ |
| Solution document ([PDF](docs/solution/Nabd-solution.pdf), [editable .docx](docs/solution/Nabd-solution.docx), [diagram sources](docs/solution/diagrams)) | ✅ to be read and reworded by every teammate |
| [Video](docs/video/nabd-video.mp4) (4:38, captions on screen; [narration script](docs/video/narration.md) for an optional voice-over) | ✅ filmed on the real network, synthetic patients |
| Backup/restore with drill, troubleshooting, security audit (peer network part) | ✅ |
| Break-glass review, per-hospital key generation, architecture diagram, frozen API for the UI | ✅ |
| Docker Compose: per-hospital LANs + WAN, 16 containers, full demo passes inside it, live network monitor | ✅ tested 2026-12-11 (Docker Desktop, macOS) |
| Each hospital its own organisation (`organisation` in `config/<hospital>.json`), safety rules locked | ✅ demo step 16, `tests/test_organisation.py` |

## Technology choices

| Component | What we use | Open source? | Why |
|---|---|---|---|
| Language | Python 3.11+ | Yes | The whole team reads it; fast to build and explain (a Go port of the gateway is the production option, see the course page) |
| HTTP API | FastAPI, Uvicorn, Pydantic | Yes (MIT / BSD) | Small, typed, self-documenting (`/docs` on every node) |
| Storage | SQLite (WAL mode), one file per department | Yes (public domain) | No database server to install or administer; survives power cuts |
| Consensus between hospitals | PySyncObj (Raft) | Yes (MIT) | A well-understood algorithm, no external service |
| Cryptography | PyCA `cryptography` (Ed25519 signatures, AES-GCM), libsodium through PyNaCl (sealed boxes), pycryptodome (Shamir secret sharing), scrypt from the standard library | Yes (Apache / BSD) | **No hand-written cryptography**: only widely audited libraries |
| HTTP client | httpx | Yes (BSD) | |
| Data model | HL7 FHIR R4 resources | Open standard | What other hospital systems can read |
| Third-party services at run time | **None**: no cloud, no external identity provider, no internet | — | Autonomy criterion |

## Credits and license

Open-source dependencies: FastAPI, Uvicorn, httpx, Pydantic, cryptography, PyNaCl (libsodium), pycryptodome, PySyncObj. MIT license (see `LICENSE`). Data model based on HL7 FHIR R4. AI assistance was used for drafting code; all design decisions are explained and owned by the team.
