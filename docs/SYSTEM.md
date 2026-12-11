# How Nabd works

This document explains the whole system: what each part does, how a piece of information moves, and what happens when something breaks. The diagrams are written in [Mermaid](https://mermaid.js.org), which GitHub draws directly. Every claim points to the code or the test that backs it.

Contents

1. [The system in one picture](#1-the-system-in-one-picture)
2. [Inside one hospital](#2-inside-one-hospital)
3. [The life of one operation](#3-the-life-of-one-operation)
4. [Four rules for working offline](#4-four-rules-for-working-offline)
5. [Handoffs: who owns the patient](#5-handoffs-who-owns-the-patient)
6. [Worklists and order tracking](#6-worklists-and-order-tracking)
7. [Logging in without a server](#7-logging-in-without-a-server)
8. [Maternity and administration](#8-maternity-and-administration)
9. [Between hospitals: the gateway](#9-between-hospitals-the-gateway)
10. [Sharing a record](#10-sharing-a-record)
11. [Reading a shared record](#11-reading-a-shared-record)
12. [Same patient, two hospitals](#12-same-patient-two-hospitals)
13. [Pharmacies, clinics and labs](#13-pharmacies-clinics-and-labs)
14. [When things break](#14-when-things-break)
15. [Security in one table](#15-security-in-one-table)
16. [Where everything is in the code](#16-where-everything-is-in-the-code)

---

## 1. The system in one picture

Every hospital runs the same installation. There is no central server, no cloud and no internet dependency.

```mermaid
flowchart LR
    subgraph A["CHU A"]
        direction TB
        A1["Emergency"] --- LANA(("hospital<br/>LAN"))
        A2["Ward"] --- LANA
        A3["Lab + blood bank"] --- LANA
        A4["Pharmacy"] --- LANA
        A5["Surgery"] --- LANA
        A6["Radiology"] --- LANA
        A7["Maternity"] --- LANA
        LANA --- GA["Gateway A"]
    end
    subgraph B["CHU B"]
        direction TB
        B1["4 departments"] --- GB["Gateway B"]
    end
    subgraph C["EHS C"]
        direction TB
        C1["2 departments"] --- GC["Gateway C"]
    end
    GA <== "shared log (Raft, 2 of 3)<br/>locked files, key pieces" ==> GB
    GB <==> GC
    GA <==> GC
    P["Pharmacy Y<br/>Lab X"] -. "signed requests,<br/>no vote" .-> GB
```

Two layers, each with one job:

| Layer | Job | Talks to |
|---|---|---|
| **Department program** (one per department, on its own PC) | Do the hospital's work: register, order, treat, assign beds, dispense, deliver, declare | The other departments of the same hospital, over the LAN |
| **Gateway** (one per hospital) | Share records with other hospitals, under a majority agreement | The other gateways, and its own departments |

A hospital never needs another hospital to do its own work. Hospitals need each other only to share records.

## 2. Inside one hospital

Each department runs the same program (`nabd/core`) with its own SQLite file. Each file holds a **copy of the whole hospital's events**, so any department can carry on alone.

```mermaid
flowchart TB
    UI["Staff screen"] -->|"POST /commands<br/>GET /worklist, /resources"| API
    subgraph Node["One department program"]
        API["HTTP API<br/>(FastAPI)"] --> AUTH["Login check<br/>signed session"]
        AUTH --> RULES["Rules<br/>role, department, required fields,<br/>consent, four-eyes"]
        RULES --> STORE
        subgraph STORE["Store (one SQLite file)"]
            LOG[("Event log<br/>append-only")]
            PROJ[("Current state<br/>FHIR resources")]
            ESC[("Beds, rooms, stock<br/>and quotas")]
            AUD[("Audit chain<br/>hash-linked")]
        end
        PULL["Copier<br/>every second"]
    end
    PULL -->|"GET /events?after=n<br/>(LAN token)"| OTHER["Other departments"]
    OTHER -->|"new events"| PULL
    PULL --> LOG
```

* **Event log.** Every action is an event with a unique id: who did what, when (hybrid logical clock), and the FHIR resource it creates or changes. Events are never edited.
* **Current state.** The events applied in order give the current version of each record (patient, encounter, order, result).
* **Copier.** Every second, each department asks every other department for the events it hasn't seen yet. An event already present is ignored, so **a cut cable can never create duplicates** (`test_replication_is_idempotent`). An event that arrives before the one it depends on waits, then is applied (`test_out_of_order_events_park_then_apply`).
* **Any path works.** If the lab cannot reach the emergency but both reach the ward, the lab still gets the emergency's events through the ward's copy.

Every department showing the same `events` count and `fingerprint` on `GET /status` proves they hold exactly the same data.

## 3. The life of one operation

A lab technician enters a troponin result while the ward is cut from the network.

```mermaid
sequenceDiagram
    autonumber
    actor T as Lab technician
    participant L as Lab program
    participant E as Emergency program
    participant W as Ward program (cut off)
    T->>L: POST /commands lab.result.entered
    L->>L: session valid? role allowed? on the lab's PC?
    L->>L: build event (unique id, clock, author)
    L->>L: one transaction: apply + write to log + audit line
    L-->>T: 200 committed
    E->>L: GET /events?after=41
    L-->>E: the new event
    E->>E: apply (same rules, same result)
    Note over W: cut off: keeps working on its own data
    W->>E: (after reconnecting) GET /events?after=37
    E-->>W: everything since, including the lab's event
    W->>W: apply, ignore what it already had
```

The rules that must give the same answer everywhere (who owns a record, version checks, quotas) run in the store on every PC. The rules that only make sense where the person typed (their role, their department, consent, the four-eyes rule) run once, at the start.

## 4. Four rules for working offline

Every operation has one of four rules, written next to it in the catalog (`nabd/shared/catalog.py`). The rule decides what is allowed when departments can't talk to each other.

```mermaid
flowchart TD
    Q{"Can two departments,<br/>cut off from each other,<br/>both do this safely?"}
    Q -->|"Yes: each action adds<br/>something new"| APPEND["APPEND<br/>vitals, notes, labour monitoring<br/>always allowed"]
    Q -->|"Only one department<br/>should change it"| OWNER["OWNER<br/>patients, encounters, orders, results<br/>only the owning department writes"]
    Q -->|"It's a scarce thing<br/>that could be used twice"| ESCROW["ESCROW<br/>beds, operating rooms, drugs, blood<br/>spend only what you hold"]
    Q -->|"It needs another hospital<br/>or a person to decide"| HOLD["HOLD<br/>referrals, identity merges<br/>recorded as pending"]
```

**Escrow is how double-booking becomes impossible, even offline.** Every bed, operating-room slot or drug quantity is controlled by exactly one department at a time. The owner can lend some ahead of time:

```mermaid
sequenceDiagram
    participant W as Ward (owns 6 beds)
    participant E as Emergency
    W->>E: escrow.granted: beds 5 and 6 are yours to use
    Note over W,E: the LAN goes down
    E->>E: bed.assigned bed-5 → OK (held by the emergency)
    E->>E: bed.assigned bed-1 → 409 refused (the ward's bed)
    W->>W: bed.assigned bed-1 → OK
    Note over W,E: reconnect: no conflict is possible
```

Tested: `test_escrow_prevents_double_booking`, `test_counted_stock_quota`, `test_blood_units_cannot_be_issued_beyond_stock`. Demo step 2 shows the refused bed.

## 5. Handoffs: who owns the patient

A clinical handoff is an **ownership transfer**. The encounter moves from one department to the next in a single event, with an optional handover note in the same transaction. At every moment exactly one department can change it.

```mermaid
stateDiagram-v2
    [*] --> Emergency: encounter.opened
    Emergency --> Ward: encounter.transferred<br/>+ handover note
    Emergency --> Referred: referral.requested (held)
    Referred --> AdmissionB: accepted at CHU B<br/>encounter.arrived
    AdmissionB --> SurgeryB: encounter.transferred
    SurgeryB --> WardB: encounter.transferred<br/>+ post-op note
    Ward --> Discharged: encounter.discharged<br/>+ bed freed (same transaction)
    WardB --> Discharged
    Discharged --> [*]
```

If the receiver is offline, it takes over when the transfer reaches it, and meanwhile the sender can no longer edit. There is never a moment where two departments both think they own the patient (`test_only_owner_writes`, `test_handover_note_travels_with_the_transfer`).

Discharge with a bed is a **compound command**: the encounter closes and the bed is freed together, or neither happens (`test_discharge_frees_the_bed_in_the_same_transaction`).

## 6. Worklists and order tracking

An order (lab test, imaging, procedure, prescription, blood) is followed by the records that answer it. Each answer points back to its order (`basedOn`, `request`, `authorizingPrescription`), so progress is found without anyone ticking a box.

```mermaid
flowchart LR
    O["lab.ordered<br/>(emergency)"] --> S["specimen collected"] --> R["result entered<br/>(technician)"] --> V["verified + released<br/>(biologist, not the same person)"]
    SO["surgery.requested"] --> SC["consent signed"] --> SB["operating room booked"] --> SR["readiness recorded"]
    BO["blood.requested"] --> BX["cross-match done"] --> BI["units issued<br/>(from stock)"]
    MO["medication.requested"] --> MD["dispensed"] --> MA["given to the patient"]
```

`GET /worklist` gives each department its home screen:

| Field | Content |
|---|---|
| `to_do` | Orders this department must perform, with the next step |
| `my_orders` | Orders this department placed, and how far each got: this is how care staff see whether the pharmacy dispensed, or the lab released |
| `patients_here` | Encounters this department currently owns |
| `held` | Items waiting for another hospital or a person |
| `stale_departments` | Departments not heard from recently: their steps may be done but not yet visible |

A step's content is shown only to a role allowed to read it. A pharmacist sees no lab orders at all (`test_worklist_follows_an_order_to_its_result`).

**Consent** (Law 18-11, art. 343–344) is the first step of a surgery order. A signed refusal (`consent.refused`) blocks booking the operating room. An emergency decision without consent is allowed but needs a written reason (`test_signed_refusal_blocks_the_operating_room`).

## 7. Logging in without a server

```mermaid
sequenceDiagram
    actor N as Nurse
    participant ER as Emergency PC
    participant LAB as Lab PC
    N->>ER: POST /auth/login (user, password)
    ER->>ER: scrypt(password) == stored hash?
    ER-->>N: session = user id + expiry, signed with the hospital's secret
    N->>LAB: GET /auth/me (same session)
    LAB->>LAB: check the signature with the same secret
    LAB-->>N: OK (no call to any login server)
```

* Passwords are stored only as scrypt hashes. Five wrong passwords lock the account on that PC for 60 seconds.
* The session lasts one shift (12 h) and is refused by other hospitals.
* The role is read from the user list at every request, so removing a user ends their access at the next restart.
* Tested in `tests/test_auth.py`; demo step 1 logs in on the emergency PC and is accepted by the lab PC.

## 8. Maternity and administration

Maternity is a department like the others: its own PC, its own beds, its own staff (midwife, obstetrician). A birth produces a legal duty for the administration, and the worklist tracks it.

```mermaid
flowchart LR
    subgraph M["Maternity (works offline)"]
        M1["patient.registered<br/>(mother)"] --> M2["encounter.opened<br/>labour"] --> M3["partogram.recorded"] --> M4["delivery.recorded"] --> M5["newborn.registered<br/>linked to the mother"]
    end
    subgraph AD["Admissions office"]
        D1["worklist: birth to declare<br/>due by …"] --> D2["birth.declared"]
    end
    M5 -->|"copied when the LAN returns"| D1
    D2 -.->|"outside the system"| REG["Commune's civil registrar"]
```

| Duty | Deadline computed by Nabd | Source |
|---|---|---|
| Declare a birth | 5 days (20 in the southern wilayas); the day of delivery not counted; a deadline ending on a Friday, Saturday or public holiday moves to the next working day | Ordonnance 70-20 art. 61–62, amended by Law 14-08 (2014); `test_birth_deadline_follows_law_14_08` |
| Declare a death | 24 hours | Ordonnance 70-20 art. 79 |

The rest of the administration:

* `coverage.recorded`: social-security cover (CNAS, CASNOS) and the Chifa card, recorded after care has started; emergency care never waits for it.
* `discharge.summary.issued`: the discharge letter.
* `GET /reports/activity`: admissions, births, deaths, discharges, referrals, operations, bed occupancy, stock, open orders, overdue declarations. **Counts only**: the hospital manager role cannot open any patient record (`test_manager_reads_no_record_and_newborn_needs_a_mother`).

## 9. Between hospitals: the gateway

```mermaid
flowchart TB
    DEP["Own departments"] -->|"held referral<br/>(bridge)"| OUT
    subgraph GW["Gateway (one per hospital)"]
        OUT[("Outbox<br/>retries with the same ids")]
        RAFT["Raft node<br/>(PySyncObj, encrypted channel)"]
        STATE["Shared log state machine<br/>signed entries, hash chain"]
        BLOB[("Locked files<br/>AES-GCM")]
        SH[("This hospital's<br/>key pieces")]
        OUT --> RAFT --> STATE
    end
    RAFT <-->|"log entries"| PEERS["Other gateways"]
    BLOB <-->|"signed HTTP"| PEERS
    SH <-->|"sealed for one hospital"| PEERS
```

* **The shared log** holds short entries: a record was shared, someone asked to read it (granted or denied), an identity was linked, a member was voted in. **It never holds medical data.**
* Each entry is signed by its hospital (Ed25519). Every hospital applies the same entries in the same order with the same rules, so they all reach the same decisions (`test_same_entries_same_state_everywhere`). Forged or replayed entries are rejected (`test_forged_and_replayed_entries`).
* An entry is final once a **majority of voting hospitals** (2 of 3) has stored it. Refused requests are logged too, so the audit includes what was denied.
* The Raft channel needs the network's secret; without it a node gets no answer.

## 10. Sharing a record

A physician at CHU A refers Karim to CHU B. The referral is held in A's emergency department; A's gateway picks it up and publishes it.

```mermaid
sequenceDiagram
    autonumber
    participant D as A: emergency
    participant GA as Gateway A
    participant GB as Gateway B
    participant GC as Gateway C
    D->>GA: held referral (patient, task, result, encounter)
    GA->>GA: encrypt the bundle with a new key (AES-GCM)
    GA->>GA: cut the key in 3 pieces, any 2 open it (Shamir, pycryptodome)
    GA->>GA: seal each piece for one hospital (libsodium sealed box)
    GA->>GB: locked file + B's sealed piece
    GA->>GC: locked file + C's sealed piece
    GA->>GB: propose record.put (who may read, why, content hash)
    GB->>GC: replicate
    Note over GA,GC: 2 of 3 stored it → final
    GA->>D: hold.resolved: completed, shared record id
```

If not enough hospitals are reachable, the job stays in the outbox and is retried with the same ids, so a retry never creates a second record. The clinical reason travels inside the locked file; the shared log only says "Referral from H-A to H-B".

## 11. Reading a shared record

**"No trace, no key."** A hospital releases its key piece only after it has seen a committed, granted read request in the shared log.

```mermaid
sequenceDiagram
    autonumber
    actor Dr as Physician at B
    participant GB as Gateway B
    participant LOG as Shared log (2 of 3)
    participant GA as Gateway A
    participant GC as Gateway C
    Dr->>GB: POST /access (record, purpose: treatment)
    GB->>LOG: access.request
    LOG-->>GB: granted (B is a recipient, role and purpose allowed)
    GB->>GA: give me your piece (request id)
    GA->>GA: is that request committed and granted? yes
    GA-->>GB: piece, sealed for B
    Note over GB,GC: if A is down, ask C instead: any 2 pieces work
    GB->>GB: open the key, decrypt, check the content hash
    GB->>GB: keep only what this role may read
    GB-->>Dr: document + origin, author, version
```

* A request that the policy refuses is still written in the log, with the reason (demo step 6).
* **Emergency (break-glass):** an emergency physician of a member hospital is granted at once, but the read is flagged. The record owner's privacy officer reviews it later; the verdict goes into the log (`test_break_glass_review`).
* The admission officer at B receives the demographics and the referral, but not the troponin value (`withheld_for_role`).

## 12. Same patient, two hospitals

There is no national patient index. Each hospital keeps its own records. To recognise the same person, the gateway shares a **blinded match key**: a keyed hash of the national ID number, never the number itself.

```mermaid
flowchart LR
    NIN["NIN at A"] --> H1["keyed hash"] --> K["match key"]
    NIN2["NIN at C"] --> H2["keyed hash"] --> K
    K --> L{"Same key already<br/>linked to another<br/>patient id?"}
    L -->|"no"| OK["linked"]
    L -->|"yes"| DIS["disputed: shown to<br/>admission officers"]
    DIS --> HUM["a person decides<br/>(identity.merge)"]
```

Nabd never merges two identities automatically (`test_identity_conflict_is_flagged_not_merged`; demo step 10).

## 13. Pharmacies, clinics and labs

Hospitals are the voting members. Pharmacies, clinics and private labs join as **secondary participants**: voted in by a majority, with a limited scope, no vote, no copy of the log and no key pieces.

```mermaid
flowchart LR
    PH["Pharmacy Y<br/>light client"] -->|"signed entry"| ANY["any hospital's gateway"]
    ANY --> CHK{"enrolled?<br/>signature valid?<br/>within its scope?"}
    CHK -->|"no"| REJ["refused before consensus"]
    CHK -->|"yes"| LOG["shared log"]
```

The pharmacy can read the prescription meant for it and publish a dispensing; it is refused the referral and can never break the glass (`test_secondary_participant_gate`, `test_learner_cannot_break_glass`; demo step 7).

## 14. When things break

| Failure (demo step) | What keeps working | What waits | Recovery measured in the demo |
|---|---|---|---|
| Ward and pharmacy cut from the LAN (2) | Emergency: registration, beds from its quota, lab order, result, validation, handover | The ward sees new events after reconnecting | Caught up within about a second, zero duplicates |
| CHU A's gateway crashes (8) | CHU B reads A's referral with pieces from B and C | A's new publications | Read in about 0.3 s |
| CHU A cut from the other hospitals (9–10) | All of A's local work | Identity link and publication queued in A's outbox | Outbox drained within seconds; the duplicate identity flagged |
| The ward's PC destroyed (12) | The other departments | Commands on the new PC until it has caught up | Rebuilt from the others in about 6 s, same fingerprint |
| Maternity cut from the LAN (14) | Admission in labour, delivery, newborn registration, maternity beds | The declaration appears at admissions after reconnecting | Declared before its deadline |
| A hospital's disks lost (`backup.py drill`) | The other hospitals | Everything at that hospital | Restored from backup, shared log caught up: about 5 s |

```mermaid
stateDiagram-v2
    [*] --> Normal
    Normal --> Isolated: link to other hospitals lost
    Isolated --> Isolated: local work continues<br/>shared updates queue in the outbox
    Isolated --> Reconciling: link back
    Reconciling --> Normal: log caught up, outbox sent<br/>same ids → no duplicates<br/>conflicts → shown to a person
```

The numbers above come from `scripts/demo_journey.py`, which writes them to `data/metrics.jsonl` and `data/recovery-report.md` on every run.

## 15. Security in one table

| Threat | Control | Test |
|---|---|---|
| Staff reading what they don't need | Read scope per role; refused reads are audited | Demo steps 5–6, `test_worklist_follows_an_order_to_its_result` |
| Password guessing, stolen session | scrypt, lockout, signed sessions bound to one hospital, 12 h expiry | `tests/test_auth.py` |
| Someone editing a department's audit log | Hash-chained audit; `/audit` reports the first broken line | `test_audit_chain_detects_tampering` |
| One hospital reading what it wasn't sent | The key needs 2 pieces, released only for a committed, granted request | `test_shamir_threshold_and_sealing`, `test_access_policy` |
| A forged or replayed shared entry | Ed25519 signatures, entry ids remembered | `test_forged_and_replayed_entries` |
| Abuse of emergency access | Flagged and reviewed by the owner's privacy officer | `test_break_glass_review` |
| A stolen department PC | **Not covered by the prototype**: needs full-disk encryption | Residual risk in the audit |

The full audit, with the six columns the brief asks for, is in [SECURITY-AUDIT.md](SECURITY-AUDIT.md).

## 16. Where everything is in the code

| Path | What it does |
|---|---|
| `nabd/shared/catalog.py` | Every operation, its rule, who may do it, who may read what |
| `nabd/env.py` | Reads `.env` (network-wide demo settings) without overriding the environment |
| `nabd/shared/organisation.py` | One hospital's own organisation (department names, where roles work, who may do what, where orders go), checked at start-up; safety classes and legal operations locked |
| `nabd/shared/auth.py` | Offline login |
| `nabd/core/app.py` | A department's HTTP API and the copier |
| `nabd/core/rules.py` | Checks done where the person typed: role, department, fields, consent, four-eyes |
| `nabd/core/store.py` | Event log, current state, ownership, versions, escrow, audit chain |
| `nabd/core/worklist.py` | Worklists, order tracking, legal deadlines, activity report |
| `nabd/gateway/state.py` | The shared log's rules: identical on every hospital |
| `nabd/gateway/ledger.py` | Raft replication |
| `nabd/gateway/crypto.py` | Signatures and encryption (PyCA), sealing (libsodium), key splitting (pycryptodome). No hand-written cryptography |
| `nabd/gateway/node.py` | Publish, read, outbox, accepting referrals, the bridge to the departments |
| `nabd/learner/client.py` | The light client for pharmacies, clinics and labs |
| `scripts/` | Start and break the network (`nabd.py`), mission control (`control.py`), keys (`genesis.py`), enrollment, accounts, backup, the demo |
| `tests/` | 48 tests, no network needed |

Related documents: [OPERATIONS.md](OPERATIONS.md) (every operation, handoffs, assumptions), [PILOT.md](PILOT.md) (equipment, training, governance), [API.md](API.md) (every endpoint), [SECURITY-AUDIT.md](SECURITY-AUDIT.md).
