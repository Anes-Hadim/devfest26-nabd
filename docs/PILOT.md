# Running Nabd in a real hospital: equipment, people, organization

The brief asks for the minimum power, equipment and connectivity; for every shared service and how it avoids being a single point of failure; for how people and organizations use, support and govern the system; and for the setup, recovery, support and training a pilot needs. This file answers those points. Measured figures say how they were measured; everything else is a plan or an assumption and is labelled as such.

## 1. Minimum equipment, power and connectivity

**Measured** on our demo (13 department programs and 3 gateways on one laptop, Apple M3, after the full demo journey):

| Measure | Result |
|---|---|
| Memory per department program | 27–31 MB (average 28 MB) |
| Memory per gateway | 23 MB |
| Processor use at rest | about 1 % of one core per program (copying from the other departments every second) |
| Writes on one department | 300 in 0.3 s (about 980 per second); median 0.7 ms, 95 % under 2.7 ms |
| Copy to another department after that burst | 0.9 s |
| Size of one event (one operation) | about 0.6 KB on average |
| Department PC rebuilt from its neighbours | about 6 s |
| Hospital restored from backup after disk loss | about 5 s from start to service |

**What this means for a hospital.** A department program needs well under 100 MB of memory and almost no processor time, so the PC already used for office work in a department is enough. Even a machine 20 times slower than our laptop would accept far more operations per second than a busy department produces. At 0.6 KB per operation, 10,000 operations a day is about 6 MB a day per department copy, about 2 GB a year: an ordinary disk holds decades.

**Minimum per hospital (plan, to confirm in the equipment survey):**

| Item | Minimum | Why |
|---|---|---|
| One PC per department | Any PC able to run Python 3.11 (Windows, Linux or macOS), 4 GB of memory, 20 GB free disk | Each department keeps working alone; its PC holds a full copy of the hospital's records |
| One PC for the gateway | Same; ideally a second one as a spare | Only the gateway talks to other hospitals |
| Local network | The existing hospital LAN, or one switch per building; no internet | Departments copy each other over the LAN |
| Link to other hospitals | Any IP link: fibre, ADSL, or a 4G router; it may be slow and drop often | Only short index lines and occasional locked files cross it; everything queues while it is down |
| Power | A UPS on every department PC and on the switch, sized for at least the time the hospital's generator needs to start | A cut never loses committed data (SQLite transactions), but staff need the PC on to work |
| Software | Python and 8 open-source packages (`requirements.txt`); no cloud service, no licence fee | Autonomy criterion |

Not tested yet: a Raspberry Pi per department (expected to work given the memory figures), and installation without internet from a USB stick of pre-downloaded packages (`pip download -r requirements.txt` on a connected machine, `pip install --no-index` at the hospital).

## 2. Shared services and single points of failure

| Shared service | Where it lives | Why it is not a single point of failure |
|---|---|---|
| **Staff identity (login)** | The user list and its password hashes are copied to every PC of the hospital | Each PC checks passwords and session signatures itself. No login server: a department cut from everything still logs its staff in |
| **Patient identity across hospitals** | No central patient index: each hospital keeps its own; the shared log holds only blinded match keys | Two records that may be the same person are flagged for a human (admission officers), never merged automatically |
| **Hosting** | Every department on its own PC; one gateway per hospital | A dead PC stops only its own department, and is rebuilt from the others. A dead gateway stops only sharing with other hospitals; local work continues and the others still read its shared records |
| **Routing** | The hospital LAN; any link between hospitals | Departments copy each other by any path (A can reach C through B). Between hospitals, any 2 of 3 can agree without the third |
| **Keys** | Each document's key is cut in 3 pieces, one per hospital; any 2 open it | No key server. Losing one hospital loses no access; one hospital alone can open nothing it was not granted |
| **The shared log (consensus)** | A copy at every hospital (Raft) | A majority (2 of 3) keeps adding lines; a returning hospital catches up |
| **Network membership** | `genesis.json` at every hospital, changed only by a majority vote | Its fingerprint is compared by phone, so a tampered copy is noticed |
| **Time** | Each program's own clock, corrected by what it receives (hybrid logical clock) | No time server needed for ordering |
| **Software updates** | Each hospital installs updates itself | No remote push; a bad update cannot reach every hospital at once |

## 3. People (humanware)

**Training plan (assumption: to be adjusted with the pilot hospital's staff):**

| Who | Training | Content |
|---|---|---|
| Every staff member | 30 minutes, at their own PC, during a shift change | Log in; their worklist; the one or two operations of their role; what the "copy from …, last heard N s ago" label means; what to do when a department is unreachable (keep working, it catches up) |
| One champion per department | Half a day | All of the above, plus helping colleagues, spotting a PC that stopped copying (`/status`), calling IT |
| Admission officers | 1 hour more | Accepting referrals, identity disputes, birth and death declarations and their deadlines |
| Privacy officer | 1 hour | Reviewing emergency (break-glass) reads, reading the shared audit log |
| Hospital IT | 1 day | Installation, accounts, backup and restore drill, rebuilding a PC, mission control, the troubleshooting table in the README |

**Paper stays the fallback**, not the enemy: if a PC itself is dead and no spare is available, staff use today's paper forms and enter them later. Each entry records who typed it and when; an update based on an old version is refused, so a late paper entry never silently overwrites newer information.

**Languages.** The screens will be in Arabic and French, the languages hospital staff use daily. Operation names and help texts come from one catalog, so adding Tamazight is a translation file, not new code. Patient names are stored as written; matching ignores accents and case.

**Digital literacy.** Each role opens on its worklist: what is waiting for me, and the next step. A role sees only the buttons it may use (`GET /catalog`). No technical words on screen.

**Support.** First line: the department champion. Second line: the hospital IT service, with the troubleshooting table in the README. Third line, during the pilot: our team.

## 4. Organizations (orgaware): who decides what

| Question | Who decides | How it is enforced |
|---|---|---|
| Can a record be shared with another hospital? | The treating physician, by referring | `referral.requested` is a physician operation; each record type has an access policy agreed by the hospitals |
| Can someone read a shared record in an emergency without permission? | The emergency physician may, at once | Every such read is flagged and reviewed by the record owner's privacy officer; the verdict is in the shared log |
| Two hospitals registered the same person differently | The admission officers concerned | The dispute is listed (`/index/disputes`) and only a person merges (`/identity/merge`) |
| Two versions of the same shared record | The author's hospital | Only the originating hospital may correct; conflicting versions are flagged, not chosen silently |
| A clinic, lab or pharmacy wants to join | A majority of member hospitals (their directors) | `member.propose` / `member.approve`, with a scope of what it may publish |
| A new hospital joins as a voter | All member hospitals | Planned maintenance: new `genesis.json`, fingerprint compared by phone |
| Day-to-day running: accounts, backups, updates | The hospital IT service | `scripts/accounts.py`, `scripts/backup.py`, the README |
| A security incident (stolen PC, suspicious reads) | Hospital director, with the privacy officer and IT | Steps below |
| Personal-data compliance | The hospital, as data controller, toward the national data-protection authority created by Law 18-07 | The audit (`docs/SECURITY-AUDIT.md`) is the basis of the declaration |
| Activity statistics | The hospital manager, for the reports sent to the wilaya health directorate | `GET /reports/activity`: counts only, never names |

**Incident steps (plan):**
1. **Stolen or lost PC:** remove its LAN token and session secret (change both in `config/<hospital>.json` and restart the other PCs); the PC's copy is protected only by full-disk encryption (see the residual risk in the audit).
2. **Suspicious reads:** the privacy officer reads the shared log (`/index/log`) and the department's audit (`/audit`), which is tamper-evident.
3. **A department's data is damaged:** `nabd.py rebuild <hospital>/<department>` from the other departments.
4. **The whole hospital's disks are lost:** `scripts/backup.py restore`, then the shared log catches up from the other hospitals.

## 5. Fitting Algerian hospitals (alignment)

| Condition | How Nabd fits it |
|---|---|
| Confidentiality and dignity | Each role reads only what its work needs; the admissions office never sees clinical content; the manager sees only counts; emergency reads are reviewed; the cause of death stays out of administrative documents; the shared log carries no medical data |
| Languages | Arabic and French screens; Tamazight can be added as a translation |
| Varying digital literacy | One worklist per role; only the allowed buttons; paper remains a fallback |
| Limited computing power | 28 MB per department program; runs on the PCs hospitals already have |
| Slow or intermittent connectivity | Nothing local depends on the internet; links between hospitals may drop for hours; updates queue and reconcile without duplicates |
| Power cuts | Committed data is never lost; a UPS keeps the PCs on until the generator starts |
| Cost | Open-source software only, no licence, no cloud subscription |

## 6. Pilot setup, step by step

1. **Equipment survey** (hospital IT, 1 week): which departments have a PC on the LAN, UPS, the link to the other pilot hospitals.
2. **Install** (hospital IT, 1 day per hospital): the README's quick start on each PC; `config/<hospital>.json` with the hospital's departments and addresses; new LAN token and session secret; `civil_status_birth_days` (20 in a southern wilaya) and this year's religious holidays in `public_holidays`.
3. **Accounts** (hospital IT): `scripts/accounts.py add …` for each staff member; `NABD_ALLOW_DEMO_TOKENS=0`.
4. **Network of hospitals** (the directors): `genesis.py --only` at each hospital, `--combine`, fingerprints compared by phone.
5. **Train** (section 3), then run the demo journey on synthetic records with the real staff.
6. **Backup drill** before go-live: `scripts/backup.py drill`.
7. **Go-live on one journey** (the referral between the two pilot hospitals), with paper in parallel for the first two weeks.

## 7. Remaining limits, and who owns each in a pilot

| Limit | Risk | Owner in a pilot |
|---|---|---|
| No encryption at rest on department PCs | A stolen PC exposes the hospital's records | Hospital IT: turn on full-disk encryption before go-live |
| Plain HTTP on the hospital LAN | Eavesdropping on the LAN | Hospital IT: separate network for department PCs, then TLS |
| The user list is copied to each PC by hand | A removed user stays active on a PC not yet updated | Hospital IT; later, replicate accounts as events |
| One gateway per hospital | Sharing pauses while it is down | Hospital IT: keep a spare PC ready |
| Adding a voting hospital needs a planned restart | Short pause in sharing | The member hospitals' directors |
| The local audit chain is not anchored elsewhere | Rewriting the whole file is not detected | Privacy officer; later, anchor its head in the shared log |
| Staff UI not finished | — | Our team (in progress) |
| Raspberry Pi and offline installation not tested | — | Our team, during the equipment survey |
| Assumptions A1–A12 in `docs/OPERATIONS.md` | Workflows that differ from the pilot hospital's | Our team with the pilot hospital's department heads |
