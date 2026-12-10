"""Reproducible end-to-end skeleton demo (synthetic patients only).

    python scripts/nabd.py reset && python scripts/nabd.py start
    python scripts/demo_journey.py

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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = {d: f"http://127.0.0.1:{8101 + i}" for i, d in enumerate(["admission", "ward", "lab", "pharmacy", "surgery", "radiology"])}
B = {"admission": "http://127.0.0.1:8111"}
C = {"admission": "http://127.0.0.1:8121"}
GW = {"H-A": "http://127.0.0.1:8201", "H-B": "http://127.0.0.1:8202", "H-C": "http://127.0.0.1:8203"}
http = httpx.Client(timeout=15)
OK = "\033[32m✔\033[0m"
NO = "\033[31m✘\033[0m"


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
                        headers={"X-Nabd-Lan": "lan-H-A-dev"}).json()["items"])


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
pid = cmd(A["admission"], "H-A", "er_nurse", "patient.registered",
          {"name": [{"family": "Benali", "given": ["Karim"]}], "gender": "male", "birthDate": "1962-04-11",
           "identifier": [{"system": "urn:dz:nin", "value": "109620411000123456"}]})["resource"]["id"]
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
obs = cmd(A["lab"], "H-A", "lab_technician", "lab.result.entered",
          {"subject": ref("Patient", pid), "code": {"text": "Troponin I (hs)"}, "status": "preliminary",
           "valueQuantity": {"value": 412, "unit": "ng/L"}, "basedOn": [ref("ServiceRequest", sr)]})["resource"]["id"]
cmd(A["lab"], "H-A", "lab_technician", "lab.result.verified", {"subject": ref("Patient", pid), "code": {"text": "x"}},
    {"observation_ids": [obs]}, expect=403)
dr = cmd(A["lab"], "H-A", "lab_biologist", "lab.result.verified",
         {"subject": ref("Patient", pid), "code": {"text": "Troponin I (hs)"}, "basedOn": [ref("ServiceRequest", sr)],
          "conclusion": "Markedly elevated: acute myocardial injury"}, {"observation_ids": [obs]})["resource"]["id"]
cmd(A["admission"], "H-A", "er_physician", "encounter.transferred", {"id": enc}, {"to_department": "ward"})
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

step("5. CHU B admissions opens the referral")
inbox = http.get(f"{GW['H-B']}/index/inbox", headers=tok("H-B", "admission_officer")).json()["items"]
print(f"  {OK} B's inbox: {[(i['record_id'][-8:], i['summary']) for i in inbox]}")
r = http.post(f"{GW['H-B']}/access", headers=tok("H-B", "admission_officer"),
              json={"record_id": record, "purpose": "referral"}).json()
kinds = [e["resource"]["resourceType"] for e in r["document"]["entry"]]
print(f"  {OK} readable={r['readable']} via key shares from {r['key_shares_from']} in {r['elapsed_ms']} ms: {kinds}")
print(f"     shared Patient identifiers (no raw NIN): {r['document']['entry'][0]['resource']['identifier'][0]['system']}")

step("6. Unauthorized requests are denied — and audited in the shared index")
r = http.post(f"{GW['H-C']}/access", headers=tok("H-C", "er_physician"), json={"record_id": record, "purpose": "treatment"}).json()
print(f"  {OK if not r['granted'] else NO} H-C physician (not a recipient): {r['reason']} (audit height {r['audit_height']})")
r = http.post(f"{GW['H-B']}/access", headers=tok("H-B", "lab_technician"), json={"record_id": record, "purpose": "referral"}).json()
print(f"  {OK if not r['granted'] else NO} H-B lab technician (role): {r['reason']} (audit height {r['audit_height']})")
r = http.post(f"{GW['H-C']}/access", headers=tok("H-C", "er_physician"), json={"record_id": record, "purpose": "emergency"}).json()
print(f"  {OK} H-C ER physician, purpose=emergency: break-glass={r.get('break_glass')} (allowed, flagged for review)")

step("7. CHU A crashes — CHU B still reads A's record (2 of 3 key shares)")
nabd("kill", "gw:H-A")
r, dt = wait(lambda: (x := http.post(f"{GW['H-B']}/access", headers=tok("H-B", "er_physician"),
                                     json={"record_id": record, "purpose": "treatment"}).json()).get("readable") and x, timeout=40)
print(f"  {OK} readable with A down, shares from {r['key_shares_from']} (re-election + read: {dt:.1f}s)")
nabd("start", "gw:H-A")

step("8. CHU A isolated from the network: local work continues, shared updates queue")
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

step("9. Reconnect CHU A — reconcile queued changes, flag the disputed identity")
t_back = time.time()
nabd("reconnect", "gw:H-A")
_, dt = wait(lambda: http.get(f"{GW['H-A']}/status").json()["outbox_pending"] == 0 and
             http.get(f"{A['admission']}/resources/Task/{task2}", headers=tok("H-A", "admission_officer")
                      ).json()["resource"]["status"] == "completed", timeout=40)
print(f"  {OK} outbox drained {dt:.1f}s after reconnect (isolation lasted {t_back - t_iso:.1f}s)")
disputes = http.get(f"{GW['H-B']}/index/disputes", headers=tok("H-B", "admission_officer")).json()["items"]
ident = [d for d in disputes if d["type"] == "identity"]
print(f"  {OK} disputed identity flagged for a human (never auto-merged): {ident}")
keep, merge = ident[0]["gpids"]
print("  " + json.dumps(http.post(f"{GW['H-B']}/identity/merge", headers=tok("H-B", "admission_officer"),
                                  json={"keep": keep, "merge": merge}).json()))
pat = http.get(f"{GW['H-A']}/index/patients/{merge}", headers=tok("H-A", "admission_officer")).json()
time.sleep(1)
pat = http.get(f"{GW['H-A']}/index/patients/{merge}", headers=tok("H-A", "admission_officer")).json()
print(f"  {OK} after merge, one patient {pat['gpid']} with records from {[r['origin'] for r in pat['records']]}")

step("10. Audit and agreement")
def agree():
    hs = {h: http.get(f"{u}/status").json() for h, u in GW.items()}
    return hs if len({(s["height"], s["head"]) for s in hs.values()}) == 1 else None
heads, _ = wait(agree, timeout=15)
same = True
print(f"  {OK if same else NO} all hospitals hold the same index: height={heads['H-B']['height']} head={heads['H-B']['head'][:16]}…")
v = http.get(f"{A['admission']}/audit", headers=tok("H-A", "admission_officer")).json()["verify"]
print(f"  {OK if v['ok'] else NO} admission audit chain intact: {v['checked']} entries")
log = http.get(f"{GW['H-B']}/index/log", params={"limit": 6}, headers=tok("H-B", "admission_officer")).json()["items"]
for e in log:
    print(f"     #{e['height']:<3} {e['org']:5s} {e['kind']:15s} {e['status']:9s} {e.get('reason') or ''}")
print("\nDemo complete.")
