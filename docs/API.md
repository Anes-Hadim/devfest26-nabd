# Nabd API for the UI

This is the contract the UI is built against. **It is frozen for the UI phase.** Changes may only add things: a new endpoint or a new field. Nothing is renamed or removed without telling both pairs. Every example below is a real response captured from `python scripts/nabd.py demo` and shortened (`…`).

Interactive docs for any running node: `http://127.0.0.1:<port>/docs`.

## Conventions

| Item | Value |
|---|---|
| Department nodes | CHU A `8101` admission, `8102` ward, `8103` lab, `8104` pharmacy, `8105` surgery, `8106` radiology, `8107` maternity; CHU B `8111`–`8114` (admission, ward, lab, surgery); CHU C `8121`–`8122` (admission, ward) |
| Gateways (one per hospital) | CHU A `8201`, CHU B `8202`, CHU C `8203` |
| Staff authentication | `POST /auth/login {"username", "password"}` on any department node (or the gateway, for the privacy officer) returns a session token; send it as `Authorization: Bearer <token>`. The token works on every node of the same hospital for 12 h, even when the LAN is cut. Demo users: user name = `user_id` from `fixtures/users.json` (e.g. `H-A-er_nurse`), password `nabd-demo`. The fixed demo tokens `tok-<hospital>-<role>` keep working until `NABD_ALLOW_DEMO_TOKENS=0` |
| Admin actions (outage buttons, votes) | Header `X-Nabd-Admin: admin-dev` (from `.env`; a real install sets its own `NABD_ADMIN_TOKEN`, and with demo tokens off the default is refused) |
| Errors | `{"detail": "<plain sentence>"}`. `401` unknown token, `403` role not allowed, `404` not found or not replicated yet, `409` refused by a rule (for example a bed outside your quota), `503` no majority of hospitals reachable |
| Roles | `admission_officer`, `er_nurse`, `er_physician`, `ward_nurse`, `ward_physician`, `lab_technician`, `lab_biologist`, `pharmacist`, `surgeon`, `or_coordinator`, `radiographer`, `radiologist`, `midwife`, `obstetrician`, `privacy_officer`, `hospital_manager`. The full list of operations per role is in [OPERATIONS.md](OPERATIONS.md) |
| CORS | Open, so the UI can be served from anywhere during the hackathon |

A role works only on its own department's node: an ER nurse sends commands to `8101`, a lab technician to `8103`. `GET /catalog` says which department each role belongs to.

## 1. Department node (one per department)

| Method and path | Who | What it is for in the UI |
|---|---|---|
| `POST /auth/login` | anyone | Log in: `{"token", "expires_in", "user": {user_id, name, role, hospital}}`; `401` with the reason (wrong password, locked for N s) |
| `GET /auth/me` | logged in | Who the token belongs to (to restore a session after a page reload) |
| `GET /worklist` `?include_done=` | staff | The department's home screen: `to_do` (orders this department must perform), `my_orders` (orders it placed, with progress), `patients_here`, `held`, `stale_departments` |
| `GET /orders/status?patient=` | staff | Fulfilment status of every order of one patient: pharmacy, lab, imaging, surgery, blood |
| `GET /reports/activity` `?hours=24` | `hospital_manager`, `admission_officer` | Administration dashboard: counts (admissions, births, deaths, discharges, referrals, operations…), patients in hospital, bed occupancy, stock, open orders per department, overdue declarations. Counts only, never names |
| `GET /catalog` | anyone | Build the screens: every operation, its rule, the roles allowed, what each role may read, and this hospital's organisation (`labels`, `role_departments`, `fingerprint`) |
| `POST /commands` | staff of this department | Do something: register, order, enter a result, assign a bed… One endpoint for every operation |
| `GET /resources/{type}` `?patient=&status=` | staff whose role may read `{type}` | Lists: patients, encounters, orders, results |
| `GET /resources/{type}/{id}` | same | One item, with its freshness (who owns it, how old the copy is) |
| `GET /resources/{type}/{id}/history` | same | Every version of an item: who changed what |
| `GET /escrow` | staff | Bed board and stock: every unit, its holder, the quotas given to other departments |
| `GET /patients/duplicates` | staff | Possible duplicate patients inside this hospital |
| `GET /parked` | staff | Events received out of order, waiting for an earlier one (should be empty) |
| `GET /audit` `?limit=` | privacy officer, manager | This department's local audit chain, with a tamper check (any other role: 403, and the refusal is logged) |
| `GET /status` | anyone | Dashboard tile: cut off or not, events count, which other departments it hears from, the organisation file's fingerprint and this department's own name |
| `POST /admin/network` `{"isolated": true}` | admin | Outage button: cut this department from the hospital network |
| `POST /admin/recovery` | admin | Leave rebuild mode without waiting for every department (a human decision) |

`/events` exists too, but only departments use it to copy each other's notebooks (it needs the hospital's LAN token). The UI must not call it.

### `POST /commands`

```json
{"type": "vitals.recorded",
 "resource": {"subject": {"reference": "Patient/H-A-pat-…"}, "code": {"text": "Heart rate"},
              "valueQuantity": {"value": 96, "unit": "/min"}},
 "body": {},
 "command_id": "optional-id-so-a-double-click-is-safe"}
```

`type` is any `type` from `/catalog`. `resource` is the FHIR resource. `body` carries operation details (for a bed: `pool_id`, `unit`, `patient_id`; for a lab validation: `observation_ids`; for a referral: `to_org`, `purpose`, `summary`, `include`).

```json
200 {"status": "committed", "event_id": "ev-1a26258f8a182b0c38669",
     "resource": {"resourceType": "Observation", "id": "H-A-obs-1a26258f8a143c0a91950"}}
403 {"detail": "role admission_officer may not perform lab.ordered"}
409 {"detail": "bed-1 is controlled by ward, not admission"}
```

Operations with extra body fields:

| Operation | Body |
|---|---|
| `encounter.transferred` | `to_department` (required); `handover_note` (optional): creates a `Communication` with category `handover`, e.g. surgery → ward post-operative care |
| `encounter.discharged` | `pool_id` + `unit` (optional): frees the bed in the same transaction; refused as a whole if the bed is not this department's to free |
| `specimen.sent` | `to_department` (default `lab`): a specimen taken on the ward becomes the lab's |
| `specimen.status.updated`, `imaging.status.updated` | `resource.id` and `resource.status` required |
| `blood.issued` | `pool_id`, `quantity` (from the lab's counted blood stock; refused beyond stock) |
| `consent.recorded` | `resource.sourceReference` = the order (`ServiceRequest/…`). In an emergency without consent: `body.emergency: true` and `body.reason` (required; Law 18-11 art. 344) |
| `consent.refused` | `resource.sourceReference` = the order. `surgery.scheduled` for that order then answers `409` until a new consent or an emergency decision is recorded |
| `newborn.registered` | `resource.extension: [{"url": "urn:nabd:mother", "valueReference": {"reference": "Patient/<mother>"}}]` required |
| `birth.declared`, `death.declared` | `resource.subject` = the newborn / the deceased; clears the item from the admissions worklist |
| `encounter.arrived` | `resource.id`: the planned encounter created when the referral was accepted |
| `bed.assigned` / `bed.released` | `pool_id`, `unit`, `patient_id` |

A referral answers `"status": "held"`: the gateway publishes it within about 2 seconds and the Task turns `completed`, with the shared record id in `output[0].valueString`.

### `GET /worklist` (lab, during the demo)

```json
{"department": "lab",
 "to_do": [{"order": {"type": "lab.ordered", "ref": "ServiceRequest/H-A-sr-…", "what": "Troponin I (hs)",
                      "patient": "H-A-pat-…", "status": "active", "ordered_by": "admission", "ordered_at": "…"},
            "performed_by": "lab",
            "progress": [{"step": "specimen collected", "done": false},
                         {"step": "result entered", "done": false},
                         {"step": "result verified and released", "done": false}],
            "next_step": "specimen collected", "done": false}],
 "my_orders": [], "patients_here": [], "held": [], "isolated": false, "stale_departments": []}
```

A finished step lists what answered it, if the reader's role may read that type: `"items": [{"ref": "DiagnosticReport/…", "status": "final", "by": "lab"}]`. The steps per order type: lab (specimen, result, verified report), imaging (exam scheduled, report), surgery (consent, room booked, readiness), blood (cross-match, units issued), prescription (dispensed, given), newborn and death (declaration, with `due_by` and `overdue`). A birth's `due_by` follows the civil status code as amended in 2014: 5 days (20 in the southern wilayas), the day of delivery not counted, moved past weekends and holidays. A consent step carries `decision` (`permit` or `deny`) and `emergency`. A step links to its order by any reference: `basedOn`, `request` or `authorizingPrescription`. **The UI must set that reference when it creates the step**, or the order never shows as done.

Show `stale_departments` on the screen: a step done in a department we have not heard from shows as not done until it reconnects.

### `GET /resources/Patient`

```json
{"items": [{"resource": {"resourceType": "Patient", "id": "H-A-pat-1a26258702a604e2334db",
              "name": [{"family": "Benali", "given": ["Karim"]}], "gender": "male", "birthDate": "1962-04-11",
              "identifier": [{"system": "urn:dz:nin", "value": "109620411000123456"},
                             {"system": "urn:nabd:match", "value": "08d161001ec4…"}, "…"],
              "meta": {"versionId": "1", "source": "H-A/admission", "tag": ["…author, event id…"]}},
            "version": 1,
            "freshness": {"owner": "admission", "authoritative": true, "stale": false}}]}
```

**Show `freshness` on every screen.** When `authoritative` is false, show "copy from <owner>, last heard N s ago"; when `stale` is true, mark it in red.

### `GET /escrow` (bed board, stock)

```json
{"pools": [{"pool_id": "beds-cardio", "owner": "ward", "kind": "units", "label": "Cardiology beds",
            "units": {"bed-1": {"state": "free", "holder": null, "patient": null},
                      "bed-5": {"state": "occupied", "holder": "admission", "patient": "H-A-pat-…"},
                      "bed-6": {"state": "free", "holder": "admission", "patient": null}}, "quantity": 0},
           {"pool_id": "stock-aspirin", "owner": "pharmacy", "kind": "count", "label": "Aspirin 100 mg",
            "units": {}, "quantity": 170}],
 "grants": [{"grant_id": "H-A-grant-…", "pool_id": "beds-cardio", "granter": "ward", "holder": "admission",
             "units": ["bed-5", "bed-6"], "remaining": 0, "status": "active"}]}
```

### `GET /status` (department)

```json
{"hospital": "H-A", "department": "admission", "isolated": false, "recovering": false,
 "events": 18, "fingerprint": "87fccf40b3a02382",
 "peers": [{"dept": "ward", "cursor": 17, "last_error": "ConnectError", "last_ok_s_ago": 6.6},
           {"dept": "lab", "cursor": 18, "last_error": null, "last_ok_s_ago": 0.5}, "…"],
 "parked": 0, "held": 0, "organisation": "3a9ec98221042944", "label": null}
```

Two departments with the same `events` and `fingerprint` hold exactly the same notebook: that is the "no duplicates" proof for the dashboard.

## 2. Gateway (one per hospital)

| Method and path | Who | What it is for in the UI |
|---|---|---|
| `POST /auth/login`, `GET /auth/me` | anyone | Login for staff who work on no department node (privacy officer). Same sessions as the departments |
| `GET /status` | anyone | Dashboard: leader or follower, majority reachable, shared-log height and head, outbox size |
| `GET /index/inbox` | staff | Admission desk: records shared with this hospital (incoming referrals) |
| `POST /referrals/{record_id}/accept` | `admission_officer` | Accept an incoming referral: creates the patient and a planned admission here. Safe to click twice |
| `POST /access` `{"record_id", "purpose"}` | staff | Open a shared record. Writes the audit line first; returns the document cut to the reader's role |
| `GET /index/patients/{gpid}` | staff | Every shared record of one patient, across hospitals |
| `GET /index/log` `?limit=` | staff | The shared audit trail: every publication, read, refusal, vote |
| `GET /index/disputes` | staff | Same person registered twice, or one record with two competing versions: needs a human |
| `POST /records/{record_id}/resolve` `{"version"}` | physicians, surgeon, obstetrician, lab biologist, radiologist | Keep one of two competing versions of a shared record |
| `POST /identity/merge` `{"keep", "merge"}` | `admission_officer` | Confirm two records are one person |
| `GET /index/break-glass` `?status=pending\|reviewed\|all` | `privacy_officer` | Emergency reads of this hospital's records |
| `POST /index/break-glass/{request_id}/review` `{"verdict", "note"}` | `privacy_officer` | Verdict `justified` or `not justified`, recorded in the shared log |
| `GET /index/members` | anyone | Who is in the network, voting or not, and their scope |
| `GET /outbox` | staff | What is waiting for the other hospitals |
| `GET /metrics` `?limit=` | anyone | Recovery measurements from the demo and the drill, for the dashboard |
| `POST /admin/network` `{"isolated": true}` | admin | Outage button: cut this hospital from the others |
| `POST /members/propose`, `POST /members/approve` | admin | Votes to let a clinic, lab or pharmacy in |

Not for the UI: `/peer/*` (between gateways, signed), `/learner/*` (used by the pharmacy and lab client), `/publish` (used by scripts; the referral flow goes through `POST /commands` with `referral.requested`).

### `GET /status` (gateway)

```json
{"org": "H-A", "isolated": false,
 "raft": {"leader": "127.0.0.1:9202", "self": "127.0.0.1:9201", "state": "follower",
          "commit_idx": 24, "log_len": 24, "partners_connected": 2},
 "quorum": true, "height": 20, "head": "ffb6798a7238…", "records": 4, "outbox_pending": 0}
```

All hospitals agree when `height` and `head` are equal everywhere. When `isolated` is true, `raft.state` is `"isolated"` and the UI should label shared information "may be out of date".

### `GET /index/inbox`

```json
{"items": [{"record_id": "H-A-rec-1a26258804ddbbf596f51", "gpid": "gp-1a262587f972f990d674d",
            "origin": "H-A", "version": 1, "summary": "Referral from H-A to H-B",
            "ts": "1796946296919.0000.H-A/gateway", "accepted": true,
            "local_patient": "H-B-pat-1a264a9c788fb8c4adfc3"}, "…"]}
```

`accepted` / `local_patient`: whether this hospital's admission desk already took the patient in, and the local record it created.
`summary` is only a neutral label; the clinical reason is inside the record and appears after `accept` or `access`.

### `POST /referrals/{record_id}/accept`

```json
{"status": "accepted", "record_id": "H-A-rec-…", "origin": "H-A",
 "local_patient": "H-B-pat-1a2625882ddc63bfb6ee8", "encounter": "H-B-enc-1a2625882e162c859bde9",
 "audit_height": 3, "key_shares_from": ["H-A", "H-B"],
 "withheld_for_role": ["DiagnosticReport", "Observation"]}
```

A second click returns `{"status": "already accepted", …}` with the same ids. Use `withheld_for_role` to show "lab results hidden for your role".

### `POST /access`

```json
{"granted": true, "readable": true,
 "document": {"resourceType": "Bundle", "type": "collection",
              "entry": [{"resource": {"resourceType": "Patient", "name": [{"family": "Benali", "given": ["Karim"]}],
                                      "identifier": [{"system": "urn:nabd:match", "value": "08d1…"}], "…": "…"}},
                        {"resource": {"resourceType": "Task", "description": "Transfer for urgent coronary angiography",
                                      "note": [{"text": "STEMI suspicion, troponin 412 ng/L"}], "…": "…"}}, "…"]},
 "withheld_for_role": [],
 "provenance": {"record_id": "H-A-rec-…", "version": 1, "origin": "H-A",
                "author": {"user_id": "H-A-er_physician", "role": "er_physician"},
                "published_at": "1796946296919.0000.H-A/gateway", "content_hash": "237a55fa3197…"},
 "key_shares_from": ["H-A", "H-B"], "audit_height": 21, "break_glass": false, "elapsed_ms": 285}
```

Denied (still `200`, and recorded in the shared log):

```json
{"granted": false, "reason": "role lab_technician not allowed", "audit_height": 22}
```

`purpose` values used by the policies: `referral`, `treatment`, `dispensing`, and `emergency` (break-glass: ER physicians of a hospital only, always flagged for review). Show the `provenance` block on every shared document: origin hospital, author, version.

### `GET /index/log`

```json
{"height": 20, "head": "ffb6798a7238…",
 "items": [{"height": 20, "kind": "identity.merge", "org": "H-B",
            "author": {"user_id": "H-B-admission_officer", "role": "admission_officer"},
            "status": "accepted", "reason": null, "prev": "91e9f9c1685f…", "hash": "ffb6798a7238…", "target": null}]}
```

`kind` is one of `record.put`, `record.resolve`, `access.request`, `access.review`, `identity.link`, `identity.merge`, `member.propose`, `member.approve`. `status` is `accepted`, `granted`, `denied`, `disputed` or `rejected`.

### `GET /index/break-glass?status=all`

```json
{"items": [{"request_id": "H-C-req-1a2625884d450775d77e0", "record_id": "H-A-rec-…",
            "by_org": "H-C", "by_user": {"user_id": "H-C-er_physician", "role": "er_physician"},
            "purpose": "emergency", "audit_height": 7,
            "review": {"verdict": "justified", "note": "patient unconscious at H-C emergency",
                       "by": {"user_id": "H-A-privacy_officer", "role": "privacy_officer"}, "org": "H-A"}}]}
```

`review` is `null` while pending.

### `GET /metrics`

```json
{"items": [{"run": "2026-12-11T00:44:52", "scenario": "hospital-crash",
            "failure": "CHU A's gateway killed (origin of the record)",
            "available": "B reads A's referral with key shares from B + C; consensus continues with 2 of 3",
            "held": "nothing shared needed A", "recovery_s": 0.33}, "…"]}
```

`scenario` is one of `department-outage`, `normal-consensus`, `hospital-crash`, `hospital-isolation`, `disk-loss-restore`.

### `GET /outbox`

```json
{"items": [{"job_id": "H-A-job-…", "kind": "publish", "status": "done", "attempts": 1,
            "last_error": "only 1 of 2 share holders reachable",
            "result": {"status": "accepted", "height": 19}}, "…"]}
```

`status` is `pending` while the hospital is cut off, and `done` once a majority accepted it.

## 3. Which screen calls what

| Screen | Calls |
|---|---|
| Login and role home | `POST /auth/login` on the department's node, then `GET /catalog` (only the buttons this role may use) and `GET /worklist` (the home screen) |
| Admission desk (sending side) | `POST /commands` (register, open encounter, triage, referral), `GET /resources/Patient`, `GET /patients/duplicates` |
| Admission desk (receiving side) | `GET /index/inbox`, `POST /referrals/{id}/accept`, `GET /index/disputes`, `POST /identity/merge` |
| Bed board | `GET /escrow`, `POST /commands` (`bed.assigned`, `bed.released`, `escrow.granted`) |
| Lab bench | `GET /worklist` (`to_do`), `POST /commands` (`specimen.collected`, `specimen.status.updated`, `lab.result.entered`, `lab.result.verified`) |
| Pharmacy | `GET /worklist`, `GET /escrow`, `POST /commands` (`medication.dispensed` with `authorizingPrescription`) |
| Radiology / surgery | `GET /worklist`, `POST /commands` (`imaging.scheduled`, `imaging.status.updated`, `imaging.report.released`; `surgery.scheduled`, `surgery.readiness.recorded`, `encounter.transferred` with `handover_note`) |
| Ward / ER doctor | `GET /worklist` (`my_orders`, `patients_here`), `GET /orders/status?patient=`, `POST /commands` (`encounter.discharged` with the bed) |
| Doctor reading a shared file | `POST /access` (show provenance and anything withheld) |
| Maternity | `GET /worklist`, `POST /commands` (`patient.registered`, `encounter.opened`, `bed.assigned`, `partogram.recorded`, `delivery.recorded`, `newborn.registered`, `surgery.requested` for a caesarean) |
| Administration | `GET /worklist` on admission (declarations due), `POST /commands` (`coverage.recorded`, `birth.declared`, `death.declared`), `GET /reports/activity` |
| Privacy officer | `GET /index/break-glass`, `POST /index/break-glass/{id}/review`, `GET /index/log` |
| Mission control (judges press the buttons) | `GET /services` and `POST /actions` on the helper (section 4), gateway `GET /status`, `GET /index/log`, `GET /outbox`, `GET /metrics` |

## 4. Mission control helper (port 8300, demo machine only)

Crash and restart can't be calls to the node itself, because the process is gone. `python scripts/control.py` runs a small service on `127.0.0.1:8300` that does it for the dashboard. Every `POST` needs `X-Nabd-Admin`.

| Method and path | What it does |
|---|---|
| `GET /services` | All 14 nodes: `name`, `kind` (department / gateway), `hospital`, `state` (`up`, `isolated`, `frozen`, `stopped`) and the node's own `/status` |
| `POST /actions {"action", "target"}` | `action`: `start`, `stop`, `kill`, `cut` (freeze), `restore`, `isolate`, `reconnect`, `rebuild`. `target`: `H-A/ward`, `gw:H-A` or `H-A` (whole hospital). Returns `{ok, output}`. `rebuild` takes up to 90 s |
| `POST /drill {"hospital": "H-A"}` | Backup, delete the hospital's data, restore, time the catch-up |
| `GET /metrics` | Same rows as the gateway's `/metrics` |

Poll `GET /services` every second for the mission-control tiles.
