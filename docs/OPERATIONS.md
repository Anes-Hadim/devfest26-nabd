# Hospital operations, who does them, and how work passes between them

The brief asks us to model what a hospital does, who performs each operation, how work passes between people, and what continues during an outage, and to *record our assumptions about responsibilities and handoffs*. This file does that for the hospital Nabd models: a CHU with emergency intake, wards, laboratory with a blood bank, pharmacy, operating theatre, radiology and maternity, plus the administration around them.

Section 1 is generated from the code (`python scripts/catalog_doc.py`), so it is exactly what the system enforces. Sections 2 to 5 are written by the team.

## 1. Every operation

<!-- generated:start -->
### Operations by department

| Department | Operation | What it does | Who may do it | Works during an outage? | Next owner |
|---|---|---|---|---|---|
| admission | `appointment.scheduled` | Schedule a visit or procedure. | admission_officer | OWNER: yes, in the department that owns the record; others see a dated copy | the department performing the visit |
| admission | `coverage.recorded` | Administrative admission: social security cover (CNAS, CASNOS, other, none) and Chifa card. | admission_officer | OWNER: yes, in the department that owns the record; others see a dated copy | — |
| admission | `death.declared` | Death declared to the commune's civil registrar within 24 h (Ordonnance 70-20, art. 79). | admission_officer | OWNER: yes, in the department that owns the record; others see a dated copy | commune's civil registrar (outside the system) |
| admission | `encounter.arrived` | The patient of a planned admission (e.g. an accepted referral) has physically arrived. | admission_officer, er_nurse | OWNER: yes, in the department that owns the record; others see a dated copy | receiving care team |
| admission | `hold.resolved` | Gateway/human finalizes a held operation (completed / rejected). | admission_officer, gateway | HOLD: recorded as pending; finished by the gateway or a person later | — |
| admission | `identity.merge.proposed` | Two records may be the same person; a human must decide. | admission_officer | HOLD: recorded as pending; finished by the gateway or a person later | admission officer (decision) |
| admission | `patient.updated` | Correct demographics; also used to confirm an identity merge (Patient.link). | admission_officer | OWNER: yes, in the department that owns the record; others see a dated copy | — |
| admission | `triage.recorded` | Emergency triage level and vitals at intake. | er_nurse, er_physician | APPEND: always, even with every cable cut | — |
| admission, lab, maternity, radiology, surgery, ward | `note.added` | Clinical note / care event. | er_nurse, er_physician, lab_biologist, midwife, obstetrician, radiologist, surgeon, ward_nurse, ward_physician | APPEND: always, even with every cable cut | — |
| admission, lab, ward | `specimen.collected` | Track a specimen. | er_nurse, lab_technician, ward_nurse | OWNER: yes, in the department that owns the record; others see a dated copy | lab |
| admission, maternity | `birth.declared` | Birth declared to the commune's civil registrar within 5 days, 20 in the southern wilayas; delivery day not counted, a weekend or holiday moves the deadline (Ordonnance 70-20, art. 61-62, Law 14-08). | admission_officer, midwife | OWNER: yes, in the department that owns the record; others see a dated copy | commune's civil registrar (outside the system) |
| admission, maternity | `encounter.opened` | Record the admission / emergency visit (women in labour are admitted directly in maternity). | admission_officer, er_nurse, er_physician, midwife, obstetrician | OWNER: yes, in the department that owns the record; others see a dated copy | triage, then the care team |
| admission, maternity | `patient.registered` | Identify or register a patient (provisional id if offline). | admission_officer, er_nurse, midwife | OWNER: yes, in the department that owns the record; others see a dated copy | ER care team (encounter) |
| admission, maternity, surgery, ward | `blood.requested` | Request blood products (group, product, units), e.g. before surgery or for a haemorrhage. | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | lab / blood bank worklist |
| admission, maternity, surgery, ward | `consent.recorded` | The patient's free and informed consent (Law 18-11, art. 343), with the signed form's reference. body.emergency + body.reason: care given without consent in an emergency (art. 344). | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | operating-room checklist |
| admission, maternity, surgery, ward | `consent.refused` | The patient or their legal representative refuses; reference of the written declaration (art. 344). Blocks booking the operating room for that procedure. | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | surgeon (the operating room cannot be booked) |
| admission, maternity, surgery, ward | `death.certified` | A physician certifies a death (the cause goes in a clinical note, not in this document). | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | admissions office (declaration) |
| admission, maternity, surgery, ward | `discharge.summary.issued` | Discharge letter for the patient and their doctor: diagnosis, treatment, follow-up. | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | the patient and their doctor |
| admission, maternity, surgery, ward | `encounter.transferred` | Hand the encounter over to the team responsible for care (ownership moves). body.handover_note adds a handover note, e.g. surgery -> ward post-operative care. | admission_officer, er_physician, midwife, obstetrician, surgeon, ward_nurse, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | the receiving department becomes the owner |
| admission, maternity, surgery, ward | `escrow.returned` | Holder gives unused reserved units back. | admission_officer, er_nurse, er_physician, midwife, obstetrician, surgeon, ward_nurse, ward_physician | ESCROW: yes, within the beds, slots or stock this department holds | — |
| admission, maternity, surgery, ward | `imaging.requested` | Request an imaging exam. | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | radiology worklist |
| admission, maternity, surgery, ward | `lab.ordered` | Order a lab test. | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | lab worklist |
| admission, maternity, surgery, ward | `medication.requested` | Prescription. | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | pharmacy worklist |
| admission, maternity, surgery, ward | `referral.requested` | Share a referral package with another hospital (gateway publishes it). | er_physician, obstetrician, surgeon, ward_physician | HOLD: recorded as pending; finished by the gateway or a person later | gateway, then the receiving hospital's admissions |
| admission, maternity, surgery, ward | `surgery.requested` | Request a procedure. | er_physician, obstetrician, surgeon, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | operating-room coordinator |
| admission, maternity, surgery, ward | `vitals.recorded` | Vital signs. | er_nurse, er_physician, midwife, obstetrician, surgeon, ward_nurse, ward_physician | APPEND: always, even with every cable cut | — |
| admission, maternity, ward | `bed.assigned` | Put a patient in a bed (own free bed or one reserved for you). | admission_officer, er_nurse, midwife, ward_nurse | ESCROW: yes, within the beds, slots or stock this department holds | — |
| admission, maternity, ward | `bed.released` | Free a bed. | admission_officer, er_nurse, midwife, ward_nurse | ESCROW: yes, within the beds, slots or stock this department holds | — |
| admission, maternity, ward | `encounter.discharged` | Discharge the patient. body.pool_id + body.unit also free the bed, in the same transaction. | er_physician, obstetrician, ward_physician | OWNER: yes, in the department that owns the record; others see a dated copy | admissions (bed freed), the patient's doctor |
| admission, maternity, ward | `transport.departed` | The patient leaves by ambulance for another hospital: vehicle, escort, time. | admission_officer, er_nurse, er_physician, midwife, ward_nurse | OWNER: yes, in the department that owns the record; others see a dated copy | receiving hospital's admissions |
| admission, ward | `medication.administered` | Administer from the ward's reserved stock (works while pharmacy is offline). | er_nurse, ward_nurse | ESCROW: yes, within the beds, slots or stock this department holds | — |
| admission, ward | `specimen.sent` | Send a specimen taken on the ward to the lab (the lab becomes its owner). | er_nurse, ward_nurse | OWNER: yes, in the department that owns the record; others see a dated copy | lab (ownership moves) |
| lab | `blood.crossmatched` | Group and cross-match result for a blood request. | lab_biologist, lab_technician | OWNER: yes, in the department that owns the record; others see a dated copy | biologist (issue) |
| lab | `blood.issued` | Issue blood units from the hospital's stock (escrow: never more than the stock). | lab_biologist | ESCROW: yes, within the beds, slots or stock this department holds | requesting team (operating room, ward) |
| lab | `lab.result.entered` | Preliminary result entered by a technician. | lab_technician | OWNER: yes, in the department that owns the record; others see a dated copy | biologist (four-eyes validation) |
| lab | `lab.result.verified` | Biologist verifies and releases the result to the requesting team (4-eyes rule). | lab_biologist | OWNER: yes, in the department that owns the record; others see a dated copy | requesting care team |
| lab | `specimen.status.updated` | Specimen received / in process / rejected (body reason in resource.note). | lab_technician | OWNER: yes, in the department that owns the record; others see a dated copy | — |
| lab, maternity, pharmacy, surgery, ward | `pool.defined` | Define a pool of scarce units (beds, OR slots) or a counted stock item. | lab_biologist, midwife, or_coordinator, pharmacist, ward_nurse | OWNER: yes, in the department that owns the record; others see a dated copy | — |
| lab, pharmacy | `stock.received` | Add stock to a counted pool (drugs; blood units from the transfusion centre). | lab_biologist, pharmacist | ESCROW: yes, within the beds, slots or stock this department holds | — |
| maternity | `delivery.recorded` | The delivery: date and time, mode (spontaneous, assisted, caesarean), outcome for mother and child. | midwife, obstetrician | OWNER: yes, in the department that owns the record; others see a dated copy | admissions office (birth declaration) |
| maternity | `newborn.registered` | Register the newborn, linked to the mother (no national ID number yet). | midwife | OWNER: yes, in the department that owns the record; others see a dated copy | admissions office (declaration within 5 days) |
| maternity | `partogram.recorded` | Labour monitoring: dilatation, contractions, fetal heart rate. | midwife, obstetrician | APPEND: always, even with every cable cut | — |
| maternity, pharmacy, surgery, ward | `escrow.granted` | Pool owner reserves units/quantity for another department to use offline. | midwife, or_coordinator, pharmacist, ward_nurse | ESCROW: yes, within the beds, slots or stock this department holds | the department receiving the quota |
| pharmacy | `medication.dispensed` | Dispense from pharmacy stock. | pharmacist | ESCROW: yes, within the beds, slots or stock this department holds | ward (administration) |
| radiology | `imaging.report.released` | Report + imaging summary available to authorized staff. | radiologist | OWNER: yes, in the department that owns the record; others see a dated copy | requesting care team |
| radiology | `imaging.scheduled` | Schedule the exam. | radiographer | OWNER: yes, in the department that owns the record; others see a dated copy | radiographer |
| radiology | `imaging.status.updated` | Exam status: arrived, in progress (checked-in), done (fulfilled), no-show. | radiographer | OWNER: yes, in the department that owns the record; others see a dated copy | — |
| surgery | `surgery.readiness.recorded` | Pre-op checklist / room readiness. | or_coordinator, surgeon | OWNER: yes, in the department that owns the record; others see a dated copy | surgeon |
| surgery | `surgery.scheduled` | Book an operating-room slot (escrow unit). | or_coordinator | ESCROW: yes, within the beds, slots or stock this department holds | surgical team |

49 operations. Rule names: APPEND never conflicts; OWNER has one owning department; ESCROW spends only reserved units; HOLD waits for agreement or a person.

### Roles: where they work and what they may read

| Role | Works in | May read |
|---|---|---|
| admission_officer | admission | Appointment, Coverage, DocumentReference, Encounter, Patient, Task, nabd:Grant, nabd:Pool |
| er_nurse | admission | Appointment, Communication, Composition, Consent, DiagnosticReport, DocumentReference, Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Observation, Patient, Procedure, ServiceRequest, Specimen, SupplyDelivery, Task, nabd:Grant, nabd:Pool |
| er_physician | admission | Appointment, Communication, Composition, Consent, DiagnosticReport, DocumentReference, Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Observation, Patient, Procedure, ServiceRequest, Specimen, SupplyDelivery, Task, nabd:Grant, nabd:Pool |
| ward_nurse | ward | Appointment, Communication, Composition, Consent, DiagnosticReport, DocumentReference, Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Observation, Patient, Procedure, ServiceRequest, Specimen, SupplyDelivery, Task, nabd:Grant, nabd:Pool |
| ward_physician | ward | Appointment, Communication, Composition, Consent, DiagnosticReport, DocumentReference, Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Observation, Patient, Procedure, ServiceRequest, Specimen, SupplyDelivery, Task, nabd:Grant, nabd:Pool |
| lab_technician | lab | DiagnosticReport, Observation, Patient, ServiceRequest, Specimen, SupplyDelivery, nabd:Pool |
| lab_biologist | lab | Communication, DiagnosticReport, Observation, Patient, ServiceRequest, Specimen, SupplyDelivery, nabd:Grant, nabd:Pool |
| pharmacist | pharmacy | Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Patient, nabd:Grant, nabd:Pool |
| surgeon | surgery | Appointment, Communication, Composition, Consent, DiagnosticReport, DocumentReference, Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Observation, Patient, Procedure, ServiceRequest, Specimen, SupplyDelivery, Task, nabd:Grant, nabd:Pool |
| or_coordinator | surgery | Appointment, Consent, Encounter, Patient, ServiceRequest, Task, nabd:Grant, nabd:Pool |
| radiographer | radiology | Appointment, DiagnosticReport, Patient, ServiceRequest |
| radiologist | radiology | Appointment, Communication, DiagnosticReport, Observation, Patient, ServiceRequest |
| gateway | * | Appointment, Communication, Composition, Consent, DiagnosticReport, DocumentReference, Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Observation, Patient, Procedure, ServiceRequest, Specimen, SupplyDelivery, Task, nabd:Grant, nabd:Pool |
| midwife | maternity | Appointment, Communication, Composition, Consent, DiagnosticReport, DocumentReference, Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Observation, Patient, Procedure, ServiceRequest, Specimen, SupplyDelivery, Task, nabd:Grant, nabd:Pool |
| obstetrician | maternity | Appointment, Communication, Composition, Consent, DiagnosticReport, DocumentReference, Encounter, MedicationAdministration, MedicationDispense, MedicationRequest, Observation, Patient, Procedure, ServiceRequest, Specimen, SupplyDelivery, Task, nabd:Grant, nabd:Pool |
| privacy_officer | governance | no record (counts only) |
| hospital_manager | governance | no record (counts only) |
<!-- generated:end -->

## 2. How work passes between people (handoffs)

A handoff in Nabd is always one of three things, and each one survives a cut cable:

1. **An ownership transfer.** The encounter moves to the receiving department (`encounter.transferred`), with an optional handover note in the same transaction. Until the receiver reconnects, it sees nothing, and the sender can no longer change the record: there is never a moment where two departments both think they own the patient.
2. **An order and a worklist.** The requesting team creates an order (lab test, imaging, blood, prescription, procedure). It appears on the performing department's `GET /worklist` as soon as that department receives it. Each step that answers the order points back to it, so the requesting team sees the progress in `my_orders`.
3. **A referral through the gateway.** A physician's referral is held locally, published by the hospital's gateway once a majority of hospitals agree, and accepted by the receiving hospital's admissions desk.

| From | To | What passes | Mechanism | If the receiver is offline |
|---|---|---|---|---|
| ER nurse | ER physician | Registered patient, triage level | Same department (shared screen) | — |
| ER physician | Lab | Test order | Order + lab worklist | Order waits in the ER's log; the lab sees it on reconnection |
| Lab technician | Biologist | Preliminary result | Four-eyes rule (`lab.result.verified` refused for the person who entered it) | — |
| Biologist | Requesting team | Validated result | `my_orders` progress, readable result | The ER sees "not done yet" and the lab in `stale_departments` |
| ER | Ward | Patient and responsibility | Ownership transfer + handover note | The ward takes over when the transfer reaches it; the ER can no longer edit |
| Ward | Pharmacy | Prescription | Order + pharmacy worklist | The ward administers from its reserved stock (escrow grant) meanwhile |
| Surgeon | Operating-room coordinator | Procedure request, consent | Order + surgery worklist (consent is the first step) | The coordinator books only rooms the theatre holds |
| Surgeon | Blood bank | Blood request | Order + lab worklist; units issued from stock | Never more units than in stock, even offline |
| Surgery | Ward | Post-operative patient | Ownership transfer + handover note | As ER → ward |
| Midwife | Admissions office | Newborn to declare | Newborn registration appears on the admissions worklist with its legal deadline | Declaration waits; the deadline is visible when the link returns |
| Physician | Admissions office | Death to declare | Death certificate on the admissions worklist, deadline 24 h | Same |
| Hospital A's physician | Hospital B's admissions | Referral package | Gateway, majority of hospitals, accept at B | Queued in A's outbox; published on reconnection |
| A's ER nurse | B's admissions | The patient in an ambulance | `transport.departed` at A, `encounter.arrived` at B | Each side records its own half |

## 3. The demo journey, mapped onto operations

Karim, 64, arrives at CHU A's emergency with chest pain. He is referred to CHU B for cardiac surgery. Meanwhile CHU A's maternity delivers a baby while cut from the hospital network. `python scripts/nabd.py demo` runs all of it.

| Demo step | Operations | Departments |
|---|---|---|
| 0 | `pool.defined`, `escrow.granted` (ward gives the ER 2 beds, pharmacy gives the ward 30 doses) | ward, pharmacy |
| 1 | login, `patient.registered`, `coverage.recorded`, `encounter.opened`, `triage.recorded` | admission |
| 2 (ward and pharmacy cut) | `bed.assigned` from the ER's quota, `lab.ordered`, `specimen.collected`, `lab.result.entered`, `lab.result.verified` (four-eyes), `encounter.transferred` + handover note | admission, lab |
| 3 | reconnect, `medication.administered` from the ward's reserved stock | ward |
| 4–5 | `referral.requested`, accept at CHU B | admission A, gateways, admission B |
| 5b | `transport.departed`, `encounter.arrived`, `encounter.transferred` (to surgery), `surgery.requested`, `consent.recorded`, `blood.requested`, `blood.crossmatched`, `blood.issued` (a 3rd unit beyond stock is refused), `surgery.scheduled`, `surgery.readiness.recorded`, `encounter.transferred` (to the ward, post-operative note) | CHU B: admission, surgery, lab, ward |
| 6–11 | access refused and audited, pharmacy and lab as secondary participants, CHU A crashes, CHU A isolated, reconciliation | gateways |
| 12 | the ward's PC is destroyed and rebuilt from the other departments | ward |
| 13 | `discharge.summary.issued`, `encounter.discharged` (frees the bed) | ward |
| 14 (maternity cut) | `patient.registered`, `encounter.opened`, `bed.assigned`, `partogram.recorded`, `delivery.recorded`, `newborn.registered`; on reconnection `birth.declared` before its deadline | maternity, admission |
| 15 | activity report for the manager (counts only) | administration |

## 4. What continues during an outage

| Failure | What keeps working | What is held | What staff see |
|---|---|---|---|
| One department cut from the LAN | Everything that department owns: registration, orders, results, its beds and stock, births | Orders to other departments wait in its log | `stale_departments` on the worklist; "copy from <owner>, last heard N s ago" on records |
| The whole LAN down (switch dead) | Every department alone, as above | Handoffs between departments | Same, for every other department |
| A department PC destroyed | The others; the PC is rebuilt from its neighbours (`nabd.py rebuild`, ~6 s in the demo) | Commands on the new PC until it has caught up | "Rebuilding, waiting for: …" |
| The hospital cut from other hospitals | All local work | Referrals, identity links: queued in the gateway's outbox | Shared information labelled "may be out of date" |
| The hospital's gateway crashes | All local work; other hospitals still read its shared records (2 of 3 key pieces) | Its new publications | Mission control shows the gateway down |
| Power cut | Whatever the UPS keeps running; data is safe on disk (SQLite transactions) | — | — |

## 5. Our assumptions (what a pilot must verify)

Each assumption is marked in the code or the demo where it matters. Facts we checked in official texts are marked **checked**.

| # | Assumption | Why it matters | What the pilot verifies |
|---|---|---|---|
| A1 | Women in labour are admitted directly in maternity (obstetric emergencies), not through general admission | `encounter.opened` and `patient.registered` are allowed to midwives | The pilot hospital's maternity circuit |
| A2 | The hospital's blood bank sits in the laboratory and receives units from the transfusion centre network (ANS) | Blood operations are lab roles; units enter with `stock.received` | Who issues blood in the pilot CHU, and who signs |
| A3 | The admissions office records social-security cover (CNAS, CASNOS, Chifa card) after care starts; emergency care never waits for it | `coverage.recorded` is separate from registration | The admissions office's real steps |
| A4 | Births must be declared within **5 days** (**20 days in the southern wilayas**) to the commune's civil registrar, by the parents or failing them by the doctor or midwife. The day of delivery is not counted, and a deadline that ends on a weekend or public holiday moves to the next working day (**checked**: Ordonnance 70-20, art. 61–62, as amended by Law 14-08 of 9 August 2014) | The worklist deadline is computed exactly this way (`birth_deadline`, tested); a southern hospital sets `civil_status_birth_days: 20` | Whether the pilot hospital hosts a civil-status office or the families declare at the commune |
| A5 | Deaths must be declared within **24 hours** (**checked**: Ordonnance 70-20, art. 79). The cause of death stays out of the administrative document | Deadline; minimum necessary for admissions | The pilot's death-certificate form |
| A6 | No medical act without the patient's free and informed consent (**checked**: Law 18-11, art. 343). A refusal can be put in writing; in an emergency the professional must give care even without consent (**checked**: art. 344). Nabd records the signed form's reference, not a scan | `consent.recorded` is the first step of a surgery order; `consent.refused` blocks booking the operating room; an emergency decision needs a written reason | The hospital's consent and refusal forms; who may sign for a minor or an unconscious patient |
| A7 | A biologist, not the technician who entered the result, validates and releases it | The four-eyes rule in `lab.result.verified` | The lab's validation practice |
| A8 | Each department has at least one PC on the hospital network, shared by its staff | One node per department | The equipment survey (see `docs/PILOT.md`) |
| A9 | The ward nurse manages the bed board and gives the ER a quota of beds for the night | Escrow grants | Who assigns beds at night in the pilot hospital |
| A10 | Ambulance transfers between hospitals are by SAMU or civil protection; each hospital records its own half | `transport.departed` / `encounter.arrived` | The transfer form used between the two pilot hospitals |
| A11 | The hospital manager needs counts, never names | `hospital_manager` reads no record | What the monthly activity report to the health directorate contains |
| A12 | A referral is decided by a physician and accepted by the receiving hospital's admissions desk | `referral.requested` roles; accept by `admission_officer` | The referral procedure agreed between the two hospitals |
