# Team 1: Hospital core (schema + skeleton)

This part covers the **35% criterion**: *"one hospital runs its core operations reliably on its own… how essential work continues during disruptions, and how the system enforces the controls in your privacy and security audit."*

## 1. What is built and tested

| Piece | File | Status |
|---|---|---|
| Operations catalog: 31 operations across 6 departments | `nabd/shared/catalog.py` | ✅ |
| Event envelope (FHIR R4 resource + origin, author, version) | `nabd/shared/events.py` | ✅ |
| Hybrid logical clock | `nabd/shared/hlc.py` | ✅ |
| Department node: log, projection, escrow, parking | `nabd/core/store.py` | ✅ |
| Command rules: RBAC, ids, 4-eyes check, identity match keys | `nabd/core/rules.py` | ✅ |
| HTTP API: commands, reads with freshness, history, duplicates, audit, catalog, LAN-cut switch | `nabd/core/app.py` | ✅ |
| Unit tests (idempotency, parking, ownership, escrow, audit tamper) | `tests/test_core.py` | ✅ |
| End-to-end run, including a ward + pharmacy LAN cut | `scripts/demo_journey.py`, steps 0–3 | ✅ |

## 2. Design decisions, and why (say these to the judges)

**One program per department, each with its own SQLite file.** The brief says "each department needs a way to keep working independently". A department that shares a central server goes down when that server does. With this design, the Lab PC keeps working if the Ward PC, the LAN switch or the hospital's server room fails. SQLite has zero administration, a single file to back up, survives power cuts (WAL journal) and runs on the old PCs hospitals actually have.

**Append-only event log, with state computed from events (event sourcing).** Every change is an immutable event carrying who did it, where, when (HLC) and which version it was based on. This gives four things the brief asks for:
- provenance ("preserve the originating organization, author and version");
- a complete history ("which version can staff rely on": `GET /resources/{type}/{id}/history`);
- an audit trail;
- replication without duplicates: `event_id` is the dedup key, so an event that arrives twice by two paths is applied once.

**Ownership, with handover as an ownership transfer.** Each resource instance has exactly one owning department. Only the owner writes it; everyone else reads a dated copy. `encounter.transferred` moves ownership, which mirrors the real clinical handover the brief keeps asking about ("hand the encounter over to the team responsible for care"). Because two departments never write the same thing, **conflicts are impossible by construction**. There is no "last writer wins" anywhere, so no data is silently lost.

**Four safety classes.** This is the core idea for the "what can staff safely do when agreement is unavailable" question.

| Class | Rule when the network is cut | Examples |
|---|---|---|
| APPEND | always allowed; never conflicts | vitals, triage, notes |
| OWNER | the owner writes; others read a copy labelled with its age (`freshness`); requests queue in the log | lab results, prescriptions, encounters |
| ESCROW | spend only units you control | beds, OR slots, drug stock |
| HOLD | recorded as pending; finalized later by the gateway or a human | referral to another hospital, identity merge |

**Escrow for scarce resources.** The ward reserves bed-5 and bed-6 for Emergency, and the pharmacy reserves 30 aspirin for the ward. The holder can use its reserve offline, and nobody else can use it. The invariant is that every unit is controlled by exactly one department at a time, so offline decisions cannot double-book. It mirrors the **ward stock (dotation)** that Algerian hospitals already use, so staff understand it immediately. Mention this in the solution document's "existing solutions" section: you digitized a paper practice that already works.

**Pull-based gossip replication.** Each department pulls the event logs of the others every second (`GET /events?after=cursor`) and serves everything it has seen, including events from third parties. If Admission→Lab is broken but Admission→Ward→Lab works, the Lab still gets the order. Events whose dependencies have not arrived yet are **parked**, then retried automatically.

**Every department is a backup of the others (rebuild).** Every department keeps every event, including other departments' events. If a PC is destroyed, a fresh install starts with an empty database and copies the whole log back from its neighbours. While it is empty it is in *recovering* mode and refuses commands (HTTP 503), so it can't, for example, define the bed pool a second time before the original arrives. It leaves that mode once it has caught up with every other department (or an admin forces it with `POST /admin/recovery` when another PC is also dead). `GET /status` shows `events` and a `fingerprint` (a hash of all event ids): equal fingerprints prove two departments hold exactly the same events. Try it with `nabd.py rebuild H-A/ward` (demo step 11). Known limit: the department's own audit log is local and is not rebuilt; the old file is kept in `data/<hospital>/destroyed-<dept>-<time>/`.

**Hybrid logical clocks.** Department PCs drift and have no NTP without internet. An HLC keeps timestamps close to wall time but guarantees causal order: a result is never ordered before its order.

**Security built in, not bolted on.** The privacy and security audit is mandatory, and these are the controls it can point to:
- RBAC per role *and* per department node (a ward nurse cannot act from the lab PC).
- Minimum-necessary read scopes (`READ_SCOPES`): a pharmacist cannot read lab results (tested).
- Four-eyes rule: the technician who entered a result cannot verify it; only a biologist can release it.
- A hash-chained audit of every command and read, with `GET /audit` showing `verify.ok`. Editing a past row breaks the chain (tested).
- Raw national ID numbers (NIN) never leave the hospital. Only a keyed hash (`urn:nabd:match`) is shared, which is used to find duplicates.

## 3. How to add an operation (about 10 minutes each)

Example: maternity, which the brief explicitly suggests. **Done**: the maternity department, blood bank, transport between hospitals, consent, administration (cover, discharge letter, birth and death declarations with their legal deadlines, activity report) were all added this way. The full list is in [OPERATIONS.md](OPERATIONS.md); regenerate it with `python scripts/catalog_doc.py` after changing the catalog.

1. Add the department to `DEPARTMENTS` and its roles (`midwife`, `obstetrician`) to `ROLES` in `catalog.py`.
2. Add entries to `CATALOG`:
   ```python
   _spec("labour.admitted", "Encounter", "create", OWNER, {"midwife", "obstetrician"}, "Admit to the delivery room."),
   _spec("delivery.recorded", "Procedure", "create", OWNER, {"obstetrician", "midwife"}, "Record the delivery."),
   _spec("newborn.registered", "Patient", "create", OWNER, {"midwife"}, "Register the newborn (linked to the mother)."),
   _spec("partogram.recorded", "Observation", "create", APPEND, {"midwife"}, "Labour monitoring."),
   ```
3. Add required fields to `REQUIRED` in `rules.py` if the resource type is new (`Procedure: ["subject", "code"]`).
4. Add the role's read scope to `READ_SCOPES`.
5. Add the department to `config/H-A.json` with a port, plus a user to `fixtures/users.json`.

Replication, audit, RBAC, `/catalog` and the UI forms pick it up automatically.

## 4. What to add next (ordered by judging impact)

**Must have before the demo** (all done on branch `core/worklists-login-discharge`)
1. ✅ **Department worklists.** `GET /worklist` (`to_do`, `my_orders`, `patients_here`, `held`) and `GET /orders/status?patient=`, in `nabd/core/worklist.py`. An order is followed by the resources that reference it (`basedOn`, `request`, `authorizingPrescription`).
2. ✅ **Missing operations the brief names.**
   - pharmacy fulfilment visible to care staff: `my_orders` and `/orders/status` show "dispensed" and "given";
   - specimen status: `specimen.sent` (ward → lab, ownership moves) and `specimen.status.updated`;
   - imaging exam status: `imaging.status.updated`;
   - surgery → ward handover: `encounter.transferred` with `body.handover_note` creates a handover `Communication` in the same transaction;
   - discharge that frees the bed: `encounter.discharged` with `body.pool_id` + `body.unit`.
3. ✅ **Compound commands.** Discharge + bed release are applied in one transaction in `Store._apply`, and refused together.
4. ✅ **Backup / restore scripts:** `scripts/backup.py` (backup, verify, restore, drill).

**Strong extras**

5. **Escrow refill policy.** The ward requests a new grant when its quota falls below a threshold. Show it on the dashboard.
6. ✅ **Real offline login.** `nabd/shared/auth.py`: scrypt passwords, signed sessions every node of the hospital accepts, lockout; `scripts/accounts.py`.
7. **Encryption at rest** on department PCs (SQLCipher) and TLS on the LAN. Put both in the audit as "implemented" or "residual risk".
8. **Arabic/French labels** for each catalog entry, so the UI is generated from `/catalog`.

## 5. Variations you can choose (and how to justify each)

| Variation | When to choose it | Trade-off to state |
|---|---|---|
| Push replication (Server-Sent Events) instead of 1 s pull | you want instant UI updates in the demo | more connections; keep pull as the fallback |
| PostgreSQL per department | big CHU with heavy load | needs a DBA; SQLite is enough for a pilot |
| CRDT (Automerge) for clinical notes | several people edit one note | more complex; APPEND already avoids conflicts |
| Run all departments on one server, one process each | small hospital with one PC room | loses the "department survives server failure" property |
| Raspberry Pi per department | to show the minimum hardware | slower; good for the "Alignment" criterion |

## 6. Interfaces the other teams rely on (do not break)

- `POST /commands {type, resource, body, command_id?}` with `Authorization: Bearer <token>`
- `GET /resources/{type}/{id}` returns `{resource, version, freshness}`; `GET /resources/{type}?patient=`
- `GET /events?after=&limit=` with `X-Nabd-Lan` (the gateway bridge uses it)
- `referral.requested` body: `{to_org, purpose, summary, include: ["Type/id", …]}`; the gateway resolves it with `hold.resolved`
- `GET /catalog`, `GET /status`, `GET /audit`, `POST /admin/network {isolated}`
