# Nabd API for the UI

This is the contract the UI is built against. **It is frozen for the UI phase.** Changes may only add things: a new endpoint or a new field. Nothing is renamed or removed without telling both pairs. Every example below is a real response captured from `python scripts/nabd.py demo` and shortened (`…`).

Interactive docs for any running node: `http://127.0.0.1:<port>/docs`.

## Conventions

| Item | Value |
|---|---|
| Department nodes | CHU A `8101` admission, `8102` ward, `8103` lab, `8104` pharmacy, `8105` surgery, `8106` radiology; CHU B `8111`–`8113` (admission, ward, lab); CHU C `8121`–`8122` (admission, ward) |
| Gateways (one per hospital) | CHU A `8201`, CHU B `8202`, CHU C `8203` |
| Staff authentication | `Authorization: Bearer <token>`. Demo tokens are `tok-<hospital>-<role>`, for example `tok-H-A-er_nurse`; the core team's login replaces them, and the header stays the same |
| Admin actions (outage buttons, votes) | Header `X-Nabd-Admin: admin-dev` (set `NABD_ADMIN_TOKEN` in a real install) |
| Errors | `{"detail": "<plain sentence>"}`. `401` unknown token, `403` role not allowed, `404` not found or not replicated yet, `409` refused by a rule (for example a bed outside your quota), `503` no majority of hospitals reachable |
| Roles | `admission_officer`, `er_nurse`, `er_physician`, `ward_nurse`, `ward_physician`, `lab_technician`, `lab_biologist`, `pharmacist`, `surgeon`, `or_coordinator`, `radiographer`, `radiologist`, `privacy_officer` |
| CORS | Open, so the UI can be served from anywhere during the hackathon |

A role works only on its own department's node: an ER nurse sends commands to `8101`, a lab technician to `8103`. `GET /catalog` says which department each role belongs to.

## 1. Department node (one per department)

| Method and path | Who | What it is for in the UI |
|---|---|---|
| `GET /catalog` | anyone | Build the screens: every operation, its rule, the roles allowed, and what each role may read |
| `POST /commands` | staff of this department | Do something: register, order, enter a result, assign a bed… One endpoint for every operation |
| `GET /resources/{type}` `?patient=&status=` | staff whose role may read `{type}` | Lists: patients, encounters, orders, results |
| `GET /resources/{type}/{id}` | same | One item, with its freshness (who owns it, how old the copy is) |
| `GET /resources/{type}/{id}/history` | same | Every version of an item: who changed what |
| `GET /escrow` | staff | Bed board and stock: every unit, its holder, the quotas given to other departments |
| `GET /patients/duplicates` | staff | Possible duplicate patients inside this hospital |
| `GET /parked` | staff | Events received out of order, waiting for an earlier one (should be empty) |
| `GET /audit` `?limit=` | staff | This department's local audit chain, with a tamper check |
| `GET /status` | anyone | Dashboard tile: cut off or not, events count, which other departments it hears from |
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

A referral answers `"status": "held"`: the gateway publishes it within about 2 seconds and the Task turns `completed`, with the shared record id in `output[0].valueString`.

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
 "parked": 0, "held": 0}
```

Two departments with the same `events` and `fingerprint` hold exactly the same notebook: that is the "no duplicates" proof for the dashboard.

## 2. Gateway (one per hospital)

| Method and path | Who | What it is for in the UI |
|---|---|---|
| `GET /status` | anyone | Dashboard: leader or follower, majority reachable, shared-log height and head, outbox size |
| `GET /index/inbox` | staff | Admission desk: records shared with this hospital (incoming referrals) |
| `POST /referrals/{record_id}/accept` | `admission_officer` | Accept an incoming referral: creates the patient and a planned admission here. Safe to click twice |
| `POST /access` `{"record_id", "purpose"}` | staff | Open a shared record. Writes the audit line first; returns the document cut to the reader's role |
| `GET /index/patients/{gpid}` | staff | Every shared record of one patient, across hospitals |
| `GET /index/log` `?limit=` | staff | The shared audit trail: every publication, read, refusal, vote |
| `GET /index/disputes` | staff | Same person registered twice: needs a human |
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
            "ts": "1796946296919.0000.H-A/gateway"}, "…"]}
```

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
| Login and role home | the core team's login, then `GET /catalog` to show only the buttons this role may use |
| Admission desk (sending side) | `POST /commands` (register, open encounter, triage, referral), `GET /resources/Patient`, `GET /patients/duplicates` |
| Admission desk (receiving side) | `GET /index/inbox`, `POST /referrals/{id}/accept`, `GET /index/disputes`, `POST /identity/merge` |
| Bed board | `GET /escrow`, `POST /commands` (`bed.assigned`, `bed.released`, `escrow.granted`) |
| Lab bench | `GET /resources/ServiceRequest?status=active`, `POST /commands` (`lab.result.entered`, `lab.result.verified`) |
| Pharmacy | `GET /escrow`, `GET /resources/MedicationRequest`, `POST /commands` (`medication.dispensed`) |
| Doctor reading a shared file | `POST /access` (show provenance and anything withheld) |
| Privacy officer | `GET /index/break-glass`, `POST /index/break-glass/{id}/review`, `GET /index/log` |
| Mission control (judges press the buttons) | every `GET /status` (departments and gateways), `POST /admin/network` on a department or gateway, `GET /metrics`, `GET /index/log`, `GET /outbox` |

Crash and restart buttons can't be HTTP calls, because the process is gone: mission control runs `python scripts/nabd.py kill gw:H-A` / `start gw:H-A` / `rebuild H-A/ward` (a small local helper, or the presenter's terminal).
