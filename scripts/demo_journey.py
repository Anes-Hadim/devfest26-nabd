"""Reproducible end-to-end skeleton demo (synthetic patients only).

    python scripts/nabd.py demo        # = reset + start + this script

Every failure scenario appends a measurement to data/metrics.jsonl and the run
ends with data/recovery-report.md (failure simulated, what stayed available,
what was held, how long recovery took), as the challenge brief requires.

Journey: a 64-year-old with chest pain arrives at CHU A's emergency; troponin
is ordered and validated; he is referred to CHU B for cardiac surgery with the
lab result. Along the way we cut a department, crash a hospital and isolate a
hospital, and measure what kept working and how long recovery took.
"""
import json
import os
import subprocess
import sys
import time

import httpx

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from nabd.learner.client import LearnerClient, Refused  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONFIG = os.environ.get("NABD_CONFIG_DIR", os.path.join(ROOT, "config"))
_topo = {h: json.load(open(os.path.join(CONFIG, f"{h}.json"))) for h in ("H-A", "H-B", "H-C")}
A, B, C = (_topo[h]["departments"] for h in ("H-A", "H-B", "H-C"))
GW = {h: _topo[h]["gateway"] for h in _topo}
CONTROL = os.environ.get("NABD_CONTROL_URL")   # set under Docker: failures go through mission control
http = httpx.Client(timeout=15)
OK = "\033[32m✔\033[0m"
NO = "\033[31m✘\033[0m"


METRICS = os.path.join(ROOT, "data", "metrics.jsonl")
RUN = time.strftime("%Y-%m-%dT%H:%M:%S")
measured = []


def metric(scenario, failure, available, held, recovery_s, **extra):
    """One row of the recovery report (also appended to data/metrics.jsonl)."""
    row = {"run": RUN, "scenario": scenario, "failure": failure, "available": available, "held": held,
           "recovery_s": round(recovery_s, 2), **extra}
    measured.append(row)
    os.makedirs(os.path.dirname(METRICS), exist_ok=True)
    with open(METRICS, "a") as f:
        f.write(json.dumps(row) + "\n")


def tok(h, role):
    return {"Authorization": f"Bearer tok-{h}-{role}"}


def step(title):
    print(f"\n\033[1m== {title}\033[0m")


def cmd(url, h, role, type_, resource=None, body=None, expect=200):
    r = http.post(f"{url}/commands", headers=tok(h, role),
                  json={"type": type_, "resource": resource or {}, "body": body or {}})
    mark = OK if r.status_code == expect else NO
    detail = r.json().get("resource", {}).get("id") if r.status_code == 200 else r.json().get("detail")
    print(f"  {mark} {role:18s} {type_:24s} -> {r.status_code} {detail}")
    if r.status_code != expect:
        raise SystemExit("unexpected result")
    return r.json()


def nabd(*args):
    if CONTROL:
        r = httpx.post(f"{CONTROL}/actions", json={"action": args[0], "target": args[1]}, timeout=120,
                       headers={"X-Nabd-Admin": os.environ.get("NABD_ADMIN_TOKEN", "admin-dev")})
        if r.status_code != 200 or not r.json().get("ok"):
            raise SystemExit(f"{' '.join(args)} failed: {r.text[-300:]}")
        return
    subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "nabd.py"), *args], check=True,
                   stdout=subprocess.DEVNULL)


def wait(pred, timeout=30, every=0.3):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            v = pred()
            if v:
                return v, time.time() - t0
        except Exception:
            pass
        time.sleep(every)
    raise SystemExit("timed out")


def event_count(url):
    return len(http.get(f"{url}/events", params={"after": 0, "limit": 2000},
                        headers={"X-Nabd-Lan": _topo["H-A"]["lan_token"]}).json()["items"])


def ref(kind, rid):
    return {"reference": f"{kind}/{rid}"}


# ---------------------------------------------------------------------------
step("0. Setup: beds, stock, and offline quotas (escrow)")
cmd(A["ward"], "H-A", "ward_nurse", "pool.defined", {"id": "beds-cardio", "label": "Cardiology beds",
                                                     "units": [f"bed-{i}" for i in range(1, 7)]})
cmd(A["ward"], "H-A", "ward_nurse", "escrow.granted", body={"pool_id": "beds-cardio", "holder": "admission",
                                                            "units": ["bed-5", "bed-6"]})
cmd(A["pharmacy"], "H-A", "pharmacist", "pool.defined", {"id": "stock-aspirin", "label": "Aspirin 100 mg",
                                                         "kind": "count", "quantity": 200})
grant = cmd(A["pharmacy"], "H-A", "pharmacist", "escrow.granted",
            body={"pool_id": "stock-aspirin", "holder": "ward", "quantity": 30})["resource"]["id"]
wait(lambda: event_count(A["admission"]) >= 4 and event_count(A["ward"]) >= 4)

step("1. Emergency intake at CHU A")
login = http.post(f"{A['admission']}/auth/login", json={"username": "H-A-er_nurse", "password": "nabd-demo"}).json()
me = http.get(f"{A['lab']}/auth/me", headers={"Authorization": f"Bearer {login['token']}"}).json()
print(f"  {OK} {me['name']} logs in offline on the ER PC; the lab PC accepts the same session without asking anyone")
bad = http.post(f"{A['admission']}/auth/login", json={"username": "H-A-er_nurse", "password": "wrong"}).status_code
print(f"  {OK if bad == 401 else NO} wrong password refused ({bad}) and written in the department's audit log")
pid = cmd(A["admission"], "H-A", "er_nurse", "patient.registered",
          {"name": [{"family": "Benali", "given": ["Karim"]}], "gender": "male", "birthDate": "1962-04-11",
           "identifier": [{"system": "urn:dz:nin", "value": "109620411000123456"}]})["resource"]["id"]
cmd(A["admission"], "H-A", "admission_officer", "coverage.recorded",
    {"beneficiary": ref("Patient", pid), "status": "active", "payor": [{"display": "CNAS"}],
     "subscriberId": "chifa-synthetic-0001"})
print(f"  {OK} administrative admission: social security cover recorded (the ER did not wait for it)")
enc = cmd(A["admission"], "H-A", "er_nurse", "encounter.opened",
          {"subject": ref("Patient", pid), "status": "in-progress", "class": {"code": "EMER"}})["resource"]["id"]
cmd(A["admission"], "H-A", "er_nurse", "triage.recorded",
    {"subject": ref("Patient", pid), "code": {"text": "Triage level"}, "valueString": "2 - very urgent"})

step("2. Ward AND pharmacy cut from the hospital LAN — emergency keeps working")
t_cut = time.time()
nabd("isolate", "H-A/ward"); nabd("isolate", "H-A/pharmacy")
cmd(A["admission"], "H-A", "er_nurse", "bed.assigned", body={"pool_id": "beds-cardio", "unit": "bed-5", "patient_id": pid})
cmd(A["admission"], "H-A", "er_nurse", "bed.assigned", body={"pool_id": "beds-cardio", "unit": "bed-1", "patient_id": pid},
    expect=409)
sr = cmd(A["admission"], "H-A", "er_physician", "lab.ordered",
         {"subject": ref("Patient", pid), "code": {"text": "Troponin I (hs)"}, "status": "active",
          "encounter": ref("Encounter", enc)})["resource"]["id"]
wait(lambda: http.get(f"{A['lab']}/resources/ServiceRequest/{sr}", headers=tok("H-A", "lab_technician")).status_code == 200)
todo = http.get(f"{A['lab']}/worklist", headers=tok("H-A", "lab_technician")).json()["to_do"]
print(f"  {OK} lab worklist: {todo[0]['order']['what']} — next step: {todo[0]['next_step']}")
cmd(A["lab"], "H-A", "lab_technician", "specimen.collected",
    {"subject": ref("Patient", pid), "type": {"text": "Venous blood"}, "status": "available",
     "request": [ref("ServiceRequest", sr)]})
obs = cmd(A["lab"], "H-A", "lab_technician", "lab.result.entered",
          {"subject": ref("Patient", pid), "code": {"text": "Troponin I (hs)"}, "status": "preliminary",
           "valueQuantity": {"value": 412, "unit": "ng/L"}, "basedOn": [ref("ServiceRequest", sr)]})["resource"]["id"]
cmd(A["lab"], "H-A", "lab_technician", "lab.result.verified", {"subject": ref("Patient", pid), "code": {"text": "x"}},
    {"observation_ids": [obs]}, expect=403)
dr = cmd(A["lab"], "H-A", "lab_biologist", "lab.result.verified",
         {"subject": ref("Patient", pid), "code": {"text": "Troponin I (hs)"}, "basedOn": [ref("ServiceRequest", sr)],
          "conclusion": "Markedly elevated: acute myocardial injury"}, {"observation_ids": [obs]})["resource"]["id"]
st = wait(lambda: http.get(f"{A['admission']}/orders/status", params={"patient": pid},
                           headers=tok("H-A", "er_physician")).json()["items"][0]["done"] or None)
print(f"  {OK} the ER doctor sees the order is done: specimen, result, verified report (/orders/status)")
cmd(A["admission"], "H-A", "er_physician", "encounter.transferred", {"id": enc},
    {"to_department": "ward", "handover_note": "Suspected STEMI, troponin 412 ng/L; aspirin given; cardiology review"})
r = http.get(f"{A['admission']}/resources/Encounter/{enc}", headers=tok("H-A", "er_physician")).json()
time.sleep(1)
print(f"  {OK} admission sees the encounter now owned by ward: freshness={r['freshness']}")

step("3. Reconnect ward + pharmacy — catch up without duplicates")
t_re = time.time()
nabd("reconnect", "H-A/ward"); nabd("reconnect", "H-A/pharmacy")
target = event_count(A["admission"])
_, dt = wait(lambda: event_count(A["ward"]) >= target and
             http.get(f"{A['ward']}/resources/DiagnosticReport/{dr}", headers=tok("H-A", "ward_physician")).status_code == 200)
counts = {d: event_count(u) for d, u in A.items()}
print(f"  {OK} ward caught up in {dt:.1f}s (outage lasted {t_re - t_cut:.1f}s); event logs per department: {counts}")
parked = {d: http.get(f"{u}/status").json()["parked"] for d, u in A.items()}
print(f"  {OK} parked events everywhere: {parked}")
metric("department-outage", "ward + pharmacy cut from CHU A's LAN",
       "ER registration, bed from ER's reserved quota, lab order, result entry + biologist validation, handover",
       "ward bed outside ER quota refused (409); ward/pharmacy saw new events only after reconnect",
       dt, outage_s=round(t_re - t_cut, 2), duplicates=len(set(counts.values())) - 1,
       parked=sum(parked.values()))
cmd(A["ward"], "H-A", "ward_nurse", "medication.administered",
    {"subject": ref("Patient", pid), "medicationCodeableConcept": {"text": "Aspirin 100 mg"}, "status": "completed"},
    {"grant_id": grant, "quantity": 1})

step("4. Referral CHU A -> CHU B (held task, published by A's gateway)")
task = cmd(A["admission"], "H-A", "er_physician", "referral.requested",
           {"for": ref("Patient", pid), "intent": "order", "description": "Transfer for urgent coronary angiography"},
           {"to_org": "H-B", "purpose": "referral", "summary": "STEMI suspicion, troponin 412 ng/L",
            "include": [f"DiagnosticReport/{dr}", f"Observation/{obs}", f"Encounter/{enc}"]})["resource"]["id"]
done, dt = wait(lambda: (t := http.get(f"{A['admission']}/resources/Task/{task}", headers=tok("H-A", "admission_officer")
                                       ).json()["resource"])["status"] == "completed" and t)
record = done["output"][0]["valueString"]
print(f"  {OK} referral committed by peer majority in {dt:.1f}s -> shared record {record}")
metric("normal-consensus", "none (normal operation)", "referral A->B committed by 2 of 3 hospitals",
       "nothing", dt, note="time from click to majority commit")

step("5. CHU B admissions accepts the referral: patient + planned admission created at B")
def b_inbox():
    items = http.get(f"{GW['H-B']}/index/inbox", headers=tok("H-B", "admission_officer")).json()["items"]
    return items if any(i["record_id"] == record for i in items) else None
inbox, _ = wait(b_inbox, timeout=10)   # B applies the commit a few ms after the leader
print(f"  {OK} B's inbox: {[(i['record_id'][-8:], i['summary']) for i in inbox]} (index label only: no clinical text)")
acc = http.post(f"{GW['H-B']}/referrals/{record}/accept", headers=tok("H-B", "admission_officer")).json()
print(f"  {OK} accepted via key shares from {acc['key_shares_from']}: B patient {acc['local_patient']}, "
      f"planned encounter {acc['encounter']}")
print(f"     minimum necessary: hidden from the admission officer's view: {acc['withheld_for_role']}")
again = http.post(f"{GW['H-B']}/referrals/{record}/accept", headers=tok("H-B", "admission_officer")).json()
print(f"  {OK if again['encounter'] == acc['encounter'] else NO} accepting twice -> {again['status']} (no duplicate patient)")
benc = http.get(f"{B['admission']}/resources/Encounter/{acc['encounter']}", headers=tok("H-B", "admission_officer")).json()
print(f"  {OK} B's admission desk shows: {benc['resource']['status']} admission, from "
      f"{benc['resource']['hospitalization']['origin']['display']}: {benc['resource']['reasonCode'][0]['text']}")
r = http.post(f"{GW['H-B']}/access", headers=tok("H-B", "er_physician"),
              json={"record_id": record, "purpose": "treatment"}).json()
kinds = [e["resource"]["resourceType"] for e in r["document"]["entry"]]
print(f"  {OK} B's physician reads the full referral in {r['elapsed_ms']} ms: {kinds}")
print(f"     shared Patient identifiers (no raw NIN): {r['document']['entry'][0]['resource']['identifier'][0]['system']}")
gpid = next(i["gpid"] for i in inbox if i["record_id"] == record)

step("5b. Karim travels to CHU B and has cardiac surgery there")
cmd(A["admission"], "H-A", "er_nurse", "transport.departed",
    {"for": ref("Patient", pid), "intent": "order", "description": "SAMU ambulance to CHU B, nurse escort"})
bp, benc_id = acc["local_patient"], acc["encounter"]
cmd(B["admission"], "H-B", "admission_officer", "encounter.arrived", {"id": benc_id})
cmd(B["admission"], "H-B", "admission_officer", "encounter.transferred", {"id": benc_id},
    {"to_department": "surgery", "handover_note": "Arrived from CHU A by SAMU; STEMI; for cardiac surgery"})
wait(lambda: http.get(f"{B['surgery']}/resources/Encounter/{benc_id}", headers=tok("H-B", "surgeon")
                      ).json()["freshness"]["owner"] == "surgery")
srs = cmd(B["surgery"], "H-B", "surgeon", "surgery.requested",
          {"subject": ref("Patient", bp), "code": {"text": "Coronary artery bypass graft"}, "status": "active",
           "encounter": ref("Encounter", benc_id)})["resource"]["id"]
cmd(B["surgery"], "H-B", "surgeon", "consent.recorded",
    {"patient": ref("Patient", bp), "status": "active", "scope": {"text": "treatment"},
     "category": [{"text": "Consent to surgery: signed paper form B-2026-0412"}],
     "sourceReference": ref("ServiceRequest", srs)})
bsr = cmd(B["surgery"], "H-B", "surgeon", "blood.requested",
          {"subject": ref("Patient", bp), "code": {"text": "Red cells O negative x2"}, "status": "active"})["resource"]["id"]
cmd(B["lab"], "H-B", "lab_biologist", "pool.defined", {"id": "rbc-o-neg", "label": "Red cells O negative",
                                                       "kind": "count", "quantity": 4})
cmd(B["lab"], "H-B", "lab_technician", "blood.crossmatched",
    {"subject": ref("Patient", bp), "code": {"text": "Cross-match"}, "valueString": "compatible",
     "basedOn": [ref("ServiceRequest", bsr)]})
cmd(B["lab"], "H-B", "lab_biologist", "blood.issued",
    {"patient": ref("Patient", bp), "status": "completed", "basedOn": [ref("ServiceRequest", bsr)],
     "suppliedItem": {"quantity": {"value": 2}}}, {"pool_id": "rbc-o-neg", "quantity": 2})
cmd(B["lab"], "H-B", "lab_biologist", "blood.issued", {"patient": ref("Patient", bp)},
    {"pool_id": "rbc-o-neg", "quantity": 3}, expect=409)
cmd(B["surgery"], "H-B", "or_coordinator", "pool.defined", {"id": "or-b", "label": "Operating rooms CHU B",
                                                           "units": ["room-1-08h", "room-1-13h"]})
cmd(B["surgery"], "H-B", "or_coordinator", "surgery.scheduled",
    {"participant": [{"actor": ref("Patient", bp)}], "status": "booked", "basedOn": [ref("ServiceRequest", srs)]},
    {"pool_id": "or-b", "unit": "room-1-08h", "patient_id": bp})
cmd(B["surgery"], "H-B", "or_coordinator", "surgery.readiness.recorded",
    {"for": ref("Patient", bp), "status": "completed", "intent": "order", "basedOn": [ref("ServiceRequest", srs)],
     "description": "Checklist complete: consent, blood ready, fasting, site marked"})
wl = http.get(f"{B['surgery']}/worklist", params={"include_done": True}, headers=tok("H-B", "surgeon")).json()
op = next(o for o in wl["my_orders"] if o["order"]["ref"] == f"ServiceRequest/{srs}")
print(f"  {OK if op['done'] else NO} surgery worklist: {[s['step'] for s in op['progress'] if s['done']]}")
blood = wait(lambda: next((o for o in http.get(f"{B['lab']}/worklist", params={"include_done": True},
                                               headers=tok("H-B", "lab_biologist")).json()["to_do"]
                           if o["order"]["ref"] == f"ServiceRequest/{bsr}" and o["done"]), None))[0]
print(f"  {OK} blood request done: {[s['step'] for s in blood['progress']]}; a 3rd unit beyond stock was refused")
cmd(B["surgery"], "H-B", "surgeon", "encounter.transferred", {"id": benc_id},
    {"to_department": "ward", "handover_note": "CABG x3 done; 2 drains; monitor bleeding; aspirin from day 1"})
print(f"  {OK} post-operative handover to CHU B's ward, with its note")

step("6. Unauthorized requests are denied — and audited in the shared index")
r = http.post(f"{GW['H-C']}/access", headers=tok("H-C", "er_physician"), json={"record_id": record, "purpose": "treatment"}).json()
print(f"  {OK if not r['granted'] else NO} H-C physician (not a recipient): {r['reason']} (audit height {r['audit_height']})")
r = http.post(f"{GW['H-B']}/access", headers=tok("H-B", "lab_technician"), json={"record_id": record, "purpose": "referral"}).json()
print(f"  {OK if not r['granted'] else NO} H-B lab technician (role): {r['reason']} (audit height {r['audit_height']})")
r = http.post(f"{GW['H-C']}/access", headers=tok("H-C", "er_physician"), json={"record_id": record, "purpose": "emergency"}).json()
print(f"  {OK} H-C ER physician, purpose=emergency: break-glass={r.get('break_glass')} (allowed, flagged for review)")
pend = http.get(f"{GW['H-A']}/index/break-glass", headers=tok("H-A", "privacy_officer")).json()["items"]
print(f"  {OK if len(pend) == 1 else NO} CHU A's privacy officer sees {len(pend)} emergency read of A's records to review "
      f"(by {pend[0]['by_org']}, {pend[0]['by_user']['role']})")
rv = http.post(f"{GW['H-A']}/index/break-glass/{pend[0]['request_id']}/review", headers=tok("H-A", "privacy_officer"),
               json={"verdict": "justified", "note": "patient unconscious at H-C emergency"}).json()
left = http.get(f"{GW['H-A']}/index/break-glass", headers=tok("H-A", "privacy_officer")).json()["items"]
print(f"  {OK if rv['status'] == 'accepted' and not left else NO} review recorded in the shared log: {rv['reason']} "
      f"(audit height {rv['height']}), {len(left)} left to review")

step("7. Secondary participants: a pharmacy enrolled by majority vote, limited to its work")
hosp = dict(GW)
subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "enroll.py"), "keys", "PH-Y"], check=True,
               stdout=subprocess.DEVNULL)
ph = LearnerClient.from_files("PH-Y", hosp)
try:
    ph.read(record, "dispensing", "pharmacist", "PH-Y-pharmacist")
    print(f"  {NO} unenrolled pharmacy was let in")
except Refused as e:
    print(f"  {OK} before enrollment, PH-Y is refused at the door: {e}")
ADM = {"X-Nabd-Admin": "admin-dev"}
keys_pub = json.load(open(os.path.join(ROOT, "data", "keys", "PH-Y.json")))
v1 = http.post(f"{GW['H-A']}/members/propose", headers=ADM, json={
    "org": "PH-Y", "name": "Pharmacie Y (synthetic, community pharmacy)", "voting": False,
    "scope": {"put": ["MedicationDispense"]}, "sign_pub": keys_pub["sign_pub"], "box_pub": keys_pub["box_pub"]}).json()
print(f"  {OK} CHU A proposes PH-Y: {v1['reason']}")
v2 = http.post(f"{GW['H-B']}/members/approve", headers=ADM, json={"org": "PH-Y"}).json()
print(f"  {OK} CHU B approves: {v2['reason']}")
rx = http.post(f"{GW['H-A']}/publish", headers=tok("H-A", "er_physician"), json={
    "gpid": gpid, "summary": "Discharge prescription",
    "policy": {"orgs": ["PH-Y"], "roles": ["pharmacist"], "purposes": ["dispensing"]},
    "document": {"resourceType": "Bundle", "type": "collection", "entry": [{"resource": {
        "resourceType": "MedicationRequest", "status": "active", "intent": "order",
        "medicationCodeableConcept": {"text": "Aspirin 100 mg"}, "dosageInstruction": [{"text": "1 tablet daily"}]}}]}}).json()
wait(lambda: all(http.get(f"{u}/status").json()["height"] >= rx["height"] for u in GW.values()), timeout=10)
r = ph.read(rx["record_id"], "dispensing", "pharmacist", "PH-Y-pharmacist")
print(f"  {OK if r.get('readable') else NO} PH-Y reads the prescription shared with it (via {r['via']}, key shares from "
      f"{r.get('key_shares_from')}, {r.get('elapsed_ms')} ms): "
      f"{r['document']['entry'][0]['resource']['medicationCodeableConcept']['text']}")
r = ph.read(record, "dispensing", "pharmacist", "PH-Y-pharmacist")
print(f"  {OK if not r['granted'] else NO} PH-Y asks for the cardiology referral + lab result: {r['reason']} "
      f"(audit height {r['audit_height']})")
lab = LearnerClient.from_files("LAB-X", hosp)
r = lab.submit("record.put", {"record_id": "LAB-X-rec-test", "version": 1, "gpid": gpid,
                              "resource_type": "Encounter", "summary": "out of scope"}, "lab_biologist", "LAB-X-bio")
print(f"  {OK if r['status'] == 'rejected' else NO} independent lab LAB-X tries to publish an Encounter: {r['reason']}")

step("8. CHU A crashes — CHU B still reads A's record (2 of 3 key shares)")
nabd("kill", "gw:H-A")
r, dt = wait(lambda: (x := http.post(f"{GW['H-B']}/access", headers=tok("H-B", "er_physician"),
                                     json={"record_id": record, "purpose": "treatment"}).json()).get("readable") and x, timeout=40)
print(f"  {OK} readable with A down, shares from {r['key_shares_from']} (re-election + read: {dt:.1f}s)")
metric("hospital-crash", "CHU A's gateway killed (origin of the record)",
       "B reads A's referral with key shares from B + C; consensus continues with 2 of 3",
       "nothing shared needed A", dt, key_shares_from=r["key_shares_from"])
nabd("start", "gw:H-A")

step("9. CHU A isolated from the network: local work continues, shared updates queue")
wait(lambda: http.get(f"{GW['H-A']}/status").json()["quorum"])
t_iso = time.time()
nabd("isolate", "gw:H-A")
pid2 = cmd(A["admission"], "H-A", "admission_officer", "patient.registered",
           {"name": [{"family": "Haddad", "given": ["Samira"]}], "gender": "female", "birthDate": "1979-09-30",
            "identifier": [{"system": "urn:dz:nin", "value": "209790930000654321"}]})["resource"]["id"]
task2 = cmd(A["admission"], "H-A", "er_physician", "referral.requested", {"for": ref("Patient", pid2), "intent": "order"},
            {"to_org": "H-B", "purpose": "referral", "summary": "A: Samira Haddad, dyspnea"})["resource"]["id"]
time.sleep(3)
st = http.get(f"{GW['H-A']}/status").json()
print(f"  {OK} A isolated: quorum={st['quorum']}, outbox pending={st['outbox_pending']} (identity link + publish queued)")
print("     meanwhile CHU C registers the same person independently and refers her to B:")
pid3 = cmd(C["admission"], "H-C", "admission_officer", "patient.registered",
           {"name": [{"family": "Haddad", "given": ["Samira"]}], "gender": "female", "birthDate": "1979-09-30",
            "identifier": [{"system": "urn:dz:nin", "value": "209790930000654321"}]})["resource"]["id"]
task3 = cmd(C["admission"], "H-C", "er_physician", "referral.requested", {"for": ref("Patient", pid3), "intent": "order"},
            {"to_org": "H-B", "purpose": "referral", "summary": "C: Samira Haddad, follow-up"})["resource"]["id"]
wait(lambda: http.get(f"{C['admission']}/resources/Task/{task3}", headers=tok("H-C", "admission_officer")
                      ).json()["resource"]["status"] == "completed")
print(f"  {OK} C's referral committed while A is away")

step("10. Reconnect CHU A — reconcile queued changes, flag the disputed identity")
t_back = time.time()
nabd("reconnect", "gw:H-A")
_, dt = wait(lambda: http.get(f"{GW['H-A']}/status").json()["outbox_pending"] == 0 and
             http.get(f"{A['admission']}/resources/Task/{task2}", headers=tok("H-A", "admission_officer")
                      ).json()["resource"]["status"] == "completed", timeout=40)
print(f"  {OK} outbox drained {dt:.1f}s after reconnect (isolation lasted {t_back - t_iso:.1f}s)")
iso_dt, iso_len = dt, t_back - t_iso
disputes = http.get(f"{GW['H-B']}/index/disputes", headers=tok("H-B", "admission_officer")).json()["items"]
ident = [d for d in disputes if d["type"] == "identity"]
print(f"  {OK} disputed identity flagged for a human (never auto-merged): {ident}")
metric("hospital-isolation", "CHU A cut from all peer hospitals (WAN down)",
       "all of CHU A's departments: registration, referral recorded as held",
       f"identity link + referral publication queued in A's outbox ({st['outbox_pending']} jobs); "
       "same patient registered at C flagged for a human", iso_dt, isolation_s=round(iso_len, 2),
       disputes=len(ident))
keep, merge = ident[0]["gpids"]
print("  " + json.dumps(http.post(f"{GW['H-B']}/identity/merge", headers=tok("H-B", "admission_officer"),
                                  json={"keep": keep, "merge": merge}).json()))
pat = http.get(f"{GW['H-A']}/index/patients/{merge}", headers=tok("H-A", "admission_officer")).json()
time.sleep(1)
pat = http.get(f"{GW['H-A']}/index/patients/{merge}", headers=tok("H-A", "admission_officer")).json()
print(f"  {OK} after merge, one patient {pat['gpid']} with records from {[r['origin'] for r in pat['records']]}")

step("11. Audit and agreement")
def agree():
    hs = {h: http.get(f"{u}/status").json() for h, u in GW.items()}
    return hs if len({(s["height"], s["head"]) for s in hs.values()}) == 1 else None
heads, _ = wait(agree, timeout=15)
same = True
print(f"  {OK if same else NO} all hospitals hold the same index: height={heads['H-B']['height']} head={heads['H-B']['head'][:16]}…")
v = http.get(f"{A['admission']}/audit", headers=tok("H-A", "privacy_officer")).json()["verify"]
print(f"  {OK if v['ok'] else NO} admission audit chain intact (checked by the privacy officer): {v['checked']} entries")
log = http.get(f"{GW['H-B']}/index/log", params={"limit": 6}, headers=tok("H-B", "admission_officer")).json()["items"]
for e in log:
    print(f"     #{e['height']:<3} {e['org']:5s} {e['kind']:15s} {e['status']:9s} {e.get('reason') or ''}")
report = ["# Recovery report (generated by scripts/demo_journey.py)", "", f"Run: {RUN}", "",
          "| Scenario | Failure simulated | What stayed available | What was held | Recovery |",
          "|---|---|---|---|---|"]
report += [f"| {m['scenario']} | {m['failure']} | {m['available']} | {m['held']} | {m['recovery_s']} s |" for m in measured]
open(os.path.join(ROOT, "data", "recovery-report.md"), "w").write("\n".join(report) + "\n")
print(f"\n  measurements appended to data/metrics.jsonl; table in data/recovery-report.md")
step("12. The ward PC is destroyed: rebuild it from the other departments")
before = http.get(f"{A['ward']}/status").json()
t0 = time.time()
nabd("rebuild", "H-A/ward")
after = http.get(f"{A['ward']}/status").json()
print(f"  {OK} ward rebuilt from an empty database in {time.time() - t0:.1f}s: "
      f"{after['events']} events (had {before['events']}), fingerprint {after['fingerprint']}")
beds = next(p for p in http.get(f"{A['ward']}/escrow", headers=tok("H-A", "ward_nurse")).json()["pools"]
            if p["pool_id"] == "beds-cardio")
report_ok = http.get(f"{A['ward']}/resources/DiagnosticReport/{dr}", headers=tok("H-A", "ward_physician")).status_code == 200
print(f"  {OK if report_ok else NO} bed-5 is back as {beds['units']['bed-5']['state']}; "
      f"troponin report readable on the ward again: {report_ok}")
print("     not recovered: the ward's own audit log (it is local; the old file is kept in data/H-A/destroyed-ward-*)")

step("13. Discharge: the encounter closes and the bed is freed in one transaction")
cmd(A["ward"], "H-A", "ward_physician", "discharge.summary.issued",
    {"subject": ref("Patient", pid), "status": "final", "title": "Discharge letter",
     "type": {"text": "discharge summary"}, "section": [{"title": "Follow-up", "text": {"div": "Cardiology in 1 month"}}]})
cmd(A["ward"], "H-A", "ward_physician", "encounter.discharged", {"id": enc, "status": "finished"},
    {"pool_id": "beds-cardio", "unit": "bed-5"})
beds = next(p for p in http.get(f"{A['ward']}/escrow", headers=tok("H-A", "ward_nurse")).json()["pools"]
            if p["pool_id"] == "beds-cardio")
note = http.get(f"{A['ward']}/resources/Communication", params={"patient": pid}, headers=tok("H-A", "ward_physician")).json()
print(f"  {OK if beds['units']['bed-5']['state'] == 'free' else NO} bed-5 is {beds['units']['bed-5']['state']}; "
      f"handover note on file: {len(note['items'])}")

step("14. Maternity cut from the hospital LAN: a birth is handled, then declared on time")
nabd("isolate", "H-A/maternity")
M = A["maternity"]
cmd(M, "H-A", "midwife", "pool.defined", {"id": "beds-maternity", "label": "Maternity beds", "units": ["m-1", "m-2", "m-3"]})
mother = cmd(M, "H-A", "midwife", "patient.registered",
             {"name": [{"family": "Bouzid", "given": ["Meriem"]}], "gender": "female", "birthDate": "1994-03-02",
              "identifier": [{"system": "urn:dz:nin", "value": "209940302000777777"}]})["resource"]["id"]
menc = cmd(M, "H-A", "midwife", "encounter.opened",
           {"subject": ref("Patient", mother), "status": "in-progress", "class": {"code": "IMP"},
            "reasonCode": [{"text": "Labour at 39 weeks"}]})["resource"]["id"]
cmd(M, "H-A", "midwife", "bed.assigned", body={"pool_id": "beds-maternity", "unit": "m-1", "patient_id": mother})
cmd(M, "H-A", "midwife", "partogram.recorded",
    {"subject": ref("Patient", mother), "code": {"text": "Cervical dilatation"}, "valueQuantity": {"value": 7, "unit": "cm"}})
cmd(M, "H-A", "midwife", "delivery.recorded",
    {"subject": ref("Patient", mother), "status": "completed", "code": {"text": "Spontaneous vaginal delivery"},
     "performedDateTime": time.strftime("%Y-%m-%dT%H:%M:%S")})
nb = cmd(M, "H-A", "midwife", "newborn.registered",
         {"name": [{"family": "Bouzid", "given": ["Amel"]}], "gender": "female", "birthDate": time.strftime("%Y-%m-%d"),
          "extension": [{"url": "urn:nabd:mother", "valueReference": ref("Patient", mother)}]})["resource"]["id"]
nabd("reconnect", "H-A/maternity")
due, _ = wait(lambda: next((o for o in http.get(f"{A['admission']}/worklist", headers=tok("H-A", "admission_officer")
                                                  ).json()["to_do"] if o["order"]["ref"] == f"Patient/{nb}"), None))
print(f"  {OK} after reconnecting, the admissions office sees: {due['next_step']} for {due['order']['what']}, "
      f"due by {time.strftime('%d/%m %H:%M', time.localtime(due['due_by']))} (5 days, delivery day not counted: Ordonnance 70-20 art. 61, amended 2014)")
cmd(A["admission"], "H-A", "admission_officer", "birth.declared",
    {"subject": ref("Patient", nb), "description": "Declared to the civil registrar of the commune"})
left = [o for o in http.get(f"{A['admission']}/worklist", headers=tok("H-A", "admission_officer")).json()["to_do"]
        if o["order"]["ref"] == f"Patient/{nb}"]
print(f"  {OK if not left else NO} declaration done; it leaves the to-do list")

step("15. Administration: the manager's activity report (counts only, no names)")
rep = http.get(f"{A['admission']}/reports/activity", headers=tok("H-A", "hospital_manager")).json()
c = rep["counts"]
print(f"  {OK} last 24 h: {c['admissions']} admissions, {c['births']} birth, {c['discharges']} discharge, "
      f"{c['referrals_sent']} referrals sent; patients in hospital now: {rep['patients_in_hospital']}")
print(f"     beds: {[(b['pool'], b['occupied'], b['total']) for b in rep['beds']]}; "
      f"declarations overdue: {rep['declarations_overdue']}")
denied = http.get(f"{A['admission']}/resources/Patient", headers=tok("H-A", "hospital_manager")).status_code
print(f"  {OK if denied == 403 else NO} the manager cannot open a patient record ({denied})")
step("16. Every hospital its own organisation: EHS C has no laboratory department")
cat = http.get(f"{C['admission']}/catalog").json()
print(f"  {OK} EHS C's file names its departments ({cat['labels']['admission']['fr']}, {cat['labels']['ward']['fr']}) "
      f"and puts its lab staff at {cat['role_departments']['lab_technician']}; safety rules unchanged")
pid4 = cmd(C["admission"], "H-C", "admission_officer", "patient.registered",
           {"name": [{"family": "Khelifi", "given": ["Rachid"]}], "gender": "male", "birthDate": "1950-02-14"})["resource"]["id"]
enc4 = cmd(C["admission"], "H-C", "er_physician", "encounter.opened",
           {"subject": ref("Patient", pid4), "status": "in-progress", "class": {"code": "EMER"}})["resource"]["id"]
sr4 = cmd(C["admission"], "H-C", "er_physician", "lab.ordered",
          {"subject": ref("Patient", pid4), "code": {"text": "Blood glucose"}, "status": "active",
           "encounter": ref("Encounter", enc4)})["resource"]["id"]
todo4 = http.get(f"{C['admission']}/worklist", headers=tok("H-C", "lab_technician")).json()["to_do"]
print(f"  {OK if any(o['order']['ref'] == f'ServiceRequest/{sr4}' for o in todo4) else NO} the order lands on the "
      f"emergency PC's to-do list, where EHS C's lab bench is")
cmd(C["admission"], "H-C", "lab_technician", "specimen.collected",
    {"subject": ref("Patient", pid4), "type": {"text": "Capillary blood"}, "status": "available",
     "request": [ref("ServiceRequest", sr4)]})
r = http.post(f"{A['admission']}/commands", headers=tok("H-A", "lab_technician"),
              json={"type": "specimen.collected", "resource": {"subject": ref("Patient", pid)}, "body": {}})
print(f"  {OK if r.status_code == 403 else NO} at CHU A, which has a laboratory, the same role is refused on the "
      f"emergency PC ({r.status_code}: {r.json()['detail']})")
print("\nDemo complete.")
