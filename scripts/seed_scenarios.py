"""Extra synthetic scenarios for scripts/seed.py --scenarios, using the live demo APIs."""
import json
import os
import time
from datetime import date, datetime, timedelta
from pathlib import Path

from scripts.enroll import keys

ADMIN = {"X-Nabd-Admin": os.getenv("NABD_ADMIN_TOKEN", "admin-dev")}
METRICS = Path(__file__).resolve().parents[1] / "data" / "metrics.jsonl"


def wait_for(description, check):
    deadline = time.monotonic() + 45
    while time.monotonic() < deadline:
        result = check()
        if result:
            return result
        time.sleep(0.4)
    raise RuntimeError(f"Timed out waiting for {description}")


def gateway(h, path, data=None, role="admission_officer"):
    headers = ADMIN if role == "admin" else {"Authorization": f"Bearer tok-{h.name}-{role}"}
    r = h.http.request("GET" if data is None else "POST", h.gateway + path, headers=headers, json=data)
    r.raise_for_status()
    result = r.json()
    if result.get("status") == "rejected":
        raise RuntimeError(f"{h.name} {path}: {result['reason']}")
    return result


def referral_id(h, key):
    task = h.existing(key, "referral.requested")
    if not task:
        return None
    r = h.http.get(h.nodes["admission"] + f"/resources/Task/{task}",
                   headers={"Authorization": f"Bearer tok-{h.name}-admission_officer"})
    resource = r.raise_for_status().json()["resource"]
    if resource["status"] == "completed":
        return resource["output"][0]["valueString"]


def duplicate_registration(a, c):
    """Let two hospitals independently assign global IDs to the same synthetic NIN."""
    def refer(h, dest):
        pid = h.send("twin", "admission_officer", "patient.registered",
                     {"name": [{"family": "Meftah", "given": ["Lyna"]}], "gender": "female",
                      "birthDate": "1988-05-02", "identifier": [{"system": "urn:dz:nin", "value": "000000000000009501"}]})
        h.send("twin", "er_physician", "referral.requested",
               {"for": {"reference": f"Patient/{pid}"}, "intent": "order", "description": "Avis spécialisé"},
               to_org=dest.name, purpose="referral", summary="Transfert interhospitalier de démonstration.")

    if not a.existing("twin", "referral.requested"):
        print("Temporarily isolating the H-A demo gateway", flush=True)
        try:
            gateway(a, "/admin/network", {"isolated": True}, "admin")
            refer(a, c)
            wait_for("queued identity and referral", lambda: gateway(a, "/status")["outbox_pending"] >= 2)
            refer(c, a)
            wait_for("H-C referral", lambda: referral_id(c, "twin"))
        finally:
            started = time.monotonic()
            gateway(a, "/admin/network", {"isolated": False}, "admin")
        wait_for("H-A to reconnect", lambda: gateway(a, "/status")["quorum"] and
                 not gateway(a, "/status")["outbox_pending"] and referral_id(a, "twin"))
        metric = {"scenario": "hospital-isolation", "run": datetime.now().isoformat(),
                  "failure": "H-A gateway isolated", "available": "Local admission and H-C referral",
                  "held": "H-A identity and referral", "recovery_s": round(time.monotonic() - started, 2)}
        with METRICS.open("a") as f:
            f.write(json.dumps(metric) + "\n")
        print(f"H-A reconnected, outbox drained in {metric['recovery_s']}s", flush=True)
    return wait_for("H-A referral", lambda: referral_id(a, "twin"))


def offline_correction(a, rid):
    # The log retains disputed publications even after a user resolves them.
    height = gateway(a, "/status")["height"]
    log = gateway(a, f"/index/log?limit={height}")["items"]
    writes = [e for e in log if e["target"] == rid and e["kind"] == "record.put"]
    if any(e["status"] == "disputed" for e in writes):
        return
    record = next(i for i in gateway(a, "/index/inbox")["items"] if i["record_id"] == rid)
    if record["version"] not in (1, 2):
        raise RuntimeError("Unexpected version of the synthetic referral")
    access = gateway(a, "/access", {"record_id": rid, "purpose": "treatment"}, "er_physician")
    document = access["document"]
    task = next(e["resource"] for e in document["entry"] if e["resource"]["resourceType"] == "Task")
    # Both editors started on v1. First correction becomes v2, second goes to review as v3.
    for version, text, expected in [(2, "Transfert prévu le matin.", "accepted"),
                                    (3, "Transfert prévu l’après-midi.", "disputed")]:
        if record["version"] >= version:
            continue
        task["note"] = [{"text": text}]
        result = gateway(a, "/publish", {
            "record_id": rid, "gpid": record["gpid"], "parent_version": 1,
            "summary": record["summary"], "document": document,
            "policy": {"orgs": ["H-C"], "roles": ["er_physician", "ward_physician", "surgeon", "admission_officer"],
                       "purposes": ["referral", "treatment"]},
        }, "er_physician")
        if result["status"] != expected:
            raise RuntimeError(f"Expected {expected} for v{version}, got {result}")
    print(f"{rid}: competing encrypted versions 2 and 3")


def admission_examples(a):
    # One provisional intake matches the registered patient by name and DOB only.
    provisional = a.send("provisional", "admission_officer", "patient.registered", {
        "name": [{"family": "Meftah", "given": ["Lyna"]}], "gender": "female", "birthDate": "1988-05-02"})
    a.send("provisional", "admission_officer", "identity.merge.proposed", {
        "for": {"reference": f"Patient/{provisional}"}, "intent": "proposal",
        "description": "Vérifier la fiche provisoire de Lyna Meftah avec le bureau des admissions.",
        "focus": {"reference": "Patient/" + a.existing("twin", "patient.registered")}})
    mother = a.send("late", "midwife", "patient.registered", {
        "name": [{"family": "Dahmani", "given": ["Leïla"]}], "gender": "female", "birthDate": "1996-09-04",
        "identifier": [{"system": "urn:dz:nin", "value": "000000000000009502"}]})
    born = (date.today() - timedelta(days=12)).isoformat()
    parent = {"reference": f"Patient/{mother}"}
    a.send("late", "midwife", "delivery.recorded", {
        "subject": parent, "status": "completed", "performedDateTime": born, "code": {"text": "Accouchement"}})
    a.send("late", "midwife", "newborn.registered", {
        "name": [{"family": "Dahmani", "given": ["Mehdi"]}], "gender": "male", "birthDate": born,
        "extension": [{"url": "urn:nabd:mother", "valueReference": parent}]})
    pid = a.send("civil", "admission_officer", "patient.registered", {
        "name": [{"family": "Abbadi", "given": ["Kamel"]}], "gender": "male", "birthDate": "1941-02-15",
        "deceasedBoolean": True, "identifier": [{"system": "urn:dz:nin", "value": "000000000000009503"}]})
    a.send("civil", "er_physician", "death.certified", {
        "subject": {"reference": f"Patient/{pid}"}, "type": {"text": "Certificat de décès"}})


def incoming_case(a, b):
    # Accept a specific seed referral. The gateway reuses the same patient and
    # encounter on a retry. Leave other referrals available for manual intake.
    rid = referral_id(b, 8)
    case = gateway(a, f"/referrals/{rid}/accept", {})
    pid, enc = case["local_patient"], case["encounter"]
    patient = {"reference": f"Patient/{pid}"}
    visit = {"subject": patient, "encounter": {"reference": f"Encounter/{enc}"}}
    a.send("arrival", "admission_officer", "encounter.arrived", {"id": enc})
    a.send("arrival", "admission_officer", "coverage.recorded",
           {"beneficiary": patient, "status": "active", "payor": [{"display": "CNAS"}], "subscriberId": "DEMO-CHU-082"})
    a.send("arrival", "admission_officer", "bed.assigned", pool_id="seed-cardio", unit="C-07", patient_id=pid)
    a.send("arrival", "er_nurse", "note.added", {
        **visit, "status": "completed", "payload": [{"contentString": "Arrivée de CHU B. Dossier de transfert reçu."}]})
    for key, label, value, unit in [("pulse", "Heart rate", 76, "/min"), ("temp", "Body temperature", 36.8, "°C")]:
        a.send(key, "er_nurse", "vitals.recorded",
               {**visit, "code": {"text": label}, "valueQuantity": {"value": value, "unit": unit}, "status": "final"})

    def request(kind, label):
        sr = a.send("arrival", "er_physician", kind,
                    {**visit, "code": {"text": label}, "status": "active", "intent": "order"})
        return [{"reference": f"ServiceRequest/{sr}"}]

    lab = request("lab.ordered", "Hémoglobine")
    a.send("arrival", "lab_technician", "specimen.collected",
           {"subject": patient, "type": {"text": "Sang veineux"}, "status": "available", "request": lab})
    test = {**visit, "code": {"text": "Hémoglobine"}, "basedOn": lab}
    obs = a.send("arrival", "lab_technician", "lab.result.entered",
                 {**test, "status": "preliminary", "valueQuantity": {"value": 13.2, "unit": "g/dL"}})
    a.send("arrival", "lab_biologist", "lab.result.verified",
           {**test, "conclusion": "Analyse terminée et validée."}, observation_ids=[obs])
    exam = request("imaging.requested", "Échographie")
    a.send("arrival", "radiographer", "imaging.scheduled",
           {"participant": [{"actor": patient}], "status": "fulfilled", "basedOn": exam,
            "start": datetime.now().astimezone().isoformat()})
    a.send("arrival", "radiologist", "imaging.report.released",
           {**visit, "code": {"text": "Échographie"}, "basedOn": exam, "status": "final",
            "conclusion": "Compte rendu transmis au service demandeur."})
    med = {"subject": patient, "medicationCodeableConcept": {"text": "Paracétamol"}}
    rx = a.send("arrival", "er_physician", "medication.requested",
                {**visit, **med, "status": "active", "intent": "order"})
    a.send("arrival", "pharmacist", "medication.dispensed", {
        **med, "status": "completed", "quantity": {"value": 1},
        "authorizingPrescription": [{"reference": f"MedicationRequest/{rx}"}]}, pool_id="seed-para", quantity=1)
    grant = a.send("arrival", "pharmacist", "escrow.granted", pool_id="seed-para", holder="admission", quantity=8)
    a.sync()
    a.send("arrival", "er_nurse", "medication.administered", {
        **med, "status": "completed", "request": {"reference": f"MedicationRequest/{rx}"}}, grant_id=grant, quantity=1)
    request("surgery.requested", "Avis de chirurgie")
    print(f"Received patient: /patient/?id={pid}")


def blood_bank(a):
    patient = {"reference": "Patient/" + a.existing(5, "patient.registered")}
    order = a.send("blood", "surgeon", "blood.requested",
                   {"subject": patient, "code": {"text": "Culots globulaires O−"}, "status": "active"})
    based = [{"reference": f"ServiceRequest/{order}"}]
    a.send("blood", "lab_technician", "blood.crossmatched",
           {"subject": patient, "code": {"text": "Compatibilité"}, "valueString": "Compatible", "basedOn": based})
    a.send("blood", "lab_biologist", "blood.issued",
           {"patient": patient, "basedOn": based, "status": "completed", "suppliedItem": {"quantity": {"value": 1}}},
           pool_id="seed-blood", quantity=1)


def review_examples(a, b, c):
    # Only create a verdict for an access generated by this invocation.
    def reviews():
        return gateway(a, "/index/break-glass?status=all", role="privacy_officer")["items"]

    for reader, key in [(b, 8), (c, "twin")]:
        rid = referral_id(a, key)
        if any(i["record_id"] == rid and i["by_org"] == reader.name for i in reviews()):
            continue
        access = gateway(reader, "/access", {"record_id": rid, "purpose": "emergency"}, "er_physician")
        if not access.get("readable") or not access["break_glass"]:
            raise RuntimeError(f"Demo access failed for {rid}")
        item = wait_for("privacy review", lambda: next(
            (i for i in reviews() if i["audit_height"] == access["audit_height"]), None))
        if key == "twin":
            gateway(a, f"/index/break-glass/{item['request_id']}/review",
                    {"verdict": "justified", "note": "Exercice de démonstration, prise en charge en urgence."},
                    "privacy_officer")

    # Leave the second vote to the demo user. No membership is activated here.
    org = "PH-DEMO"
    if org not in gateway(a, "/index/members"):
        gateway(b, "/members/propose", {"org": org, "name": "Pharmacie de démonstration", "voting": False,
                                       "scope": {"put": ["MedicationDispense"]}, **keys(org)}, "admin")


def scenarios(a, b, c):
    def synced():
        states = [gateway(h, "/status") for h in (a, b, c)]
        return (all(s["quorum"] and not s["isolated"] and not s["outbox_pending"] for s in states)
                and len({s["head"] for s in states}) == 1)

    wait_for("initial referrals", lambda: all(referral_id(h, 8) for h in (a, b, c)))
    wait_for("gateway consensus", synced)
    rid = duplicate_registration(a, c)
    wait_for("identity synchronization", synced)
    offline_correction(a, rid)
    wait_for("record synchronization", synced)
    admission_examples(a)
    incoming_case(a, b)
    blood_bank(a)
    review_examples(a, b, c)
    wait_for("final gateway synchronization", synced)
    print("Open disputes:", gateway(a, "/index/disputes")["items"])
