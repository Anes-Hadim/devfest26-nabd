"""Populate the running local demo network with synthetic UI examples.

Run with .venv/bin/python scripts/seed.py after scripts/nabd.py start.
All writes use normal commands. Stable keys let a rerun resume after interruption
without overwriting records that have since been edited in the UI.
"""
import argparse
import json
import os
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))  # scripts/nabd.py would otherwise shadow the package
from nabd.shared.catalog import ROLES  # noqa: E402

# The numbers are persistent fixture keys, independent of names and display order.
PATIENTS = {
    "H-A": [
        (1, "Nadia", "Bensaïd", "female", "1968-04-12"),
        (2, "Yacine", "Mansouri", "male", "1959-09-23"),
        (3, "Salima", "Kaci", "female", "1980-01-07"),
        (4, "Riad", "Belaïd", "male", "1974-11-16"),
        (5, "Lina", "Merabet", "female", "1998-05-30"),
        (6, "Fares", "Boudiaf", "male", "1987-12-02"),
        (7, "Walid", "Cherif", "male", "2002-08-22"),
        (8, "Lamia", "Amrani", "female", "1970-03-19"),
        (9, "Ismaïl", "Saïdi", "male", "2014-03-07"),
        (10, "Amel", "Benkhelifa", "female", "1993-09-17"),
        (11, "Youcef", "Bouziane", "male", "1948-02-25"),
        (12, "Dounia", "Haddadi", "female", "1983-06-05"),
        (13, "Ilyes", "Lounis", "male", "2022-05-12"),
        (14, "Hania", "Rahmani", "female", "2000-01-28"),
        (15, "Samir", "Zeroual", "male", "1965-07-24"),
        (16, "Inès", "Aït Ali", "female", "1997-03-20"),
        (17, "Soumia", "Hamidi", "female", "1991-06-14"),
        (18, "Sabrina", "Mokrani", "female", "1999-10-08"),
    ],
    "H-B": [
        (1, "Nabil", "Ouali", "male", "1961-12-04"),
        (2, "Lila", "Touati", "female", "1972-04-14"),
        (3, "Farid", "Messaoudi", "male", "1984-02-18"),
        (4, "Sonia", "Benamar", "female", "1969-05-05"),
        (5, "Sofiane", "Ayadi", "male", "1978-08-11"),
        (6, "Maya", "Abbas", "female", "1995-10-21"),
        (7, "Omar", "Djebbar", "male", "1956-12-07"),
        (8, "Manel", "Belkacem", "female", "2004-07-16"),
    ],
    "H-C": [
        (1, "Rachida", "Taleb", "female", "1968-11-02"),
        (2, "Ali", "Boumediene", "male", "1976-03-18"),
        (3, "Malika", "Khelifi", "female", "1949-04-13"),
        (4, "Adel", "Chabane", "male", "1962-07-21"),
        (7, "Sara", "Khaldi", "female", "1992-05-08"),
        (8, "Anis", "Tahar", "male", "1989-09-10"),
    ],
}


def ref(kind, rid):
    return {"reference": f"{kind}/{rid}"}


class Hospital:
    def __init__(self, http, hospital):
        self.http = http
        self.name = hospital
        config = json.loads((ROOT / "config" / f"{hospital}.json").read_text())
        self.nodes = config["departments"]
        self.gateway = config["gateway"]
        if any(httpx.URL(url).host not in {"127.0.0.1", "localhost"} for url in [*self.nodes.values(), self.gateway]):
            raise ValueError("The seed script only supports local demo nodes")
        self.lan = {"X-Nabd-Lan": os.getenv("NABD_LAN_TOKEN", config["lan_token"])}
        self.created = 0
        self.ids = {}

    def existing(self, key, operation):
        return self.ids.get(f"ev-ui-seed-{self.name}-{key}-{operation}")

    def sync(self):
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            states = []
            for dept, url in self.nodes.items():
                s = self.http.get(url + "/status").raise_for_status().json()
                if (s["hospital"], s["department"]) != (self.name, dept) or s["isolated"]:
                    raise RuntimeError(f"Unexpected or isolated node at {url}")
                states.append(s)
            if (len({s["fingerprint"] for s in states}) == 1
                    and not any(s["recovering"] or s["parked"] for s in states)):
                return states[0]["events"]
            time.sleep(0.5)
        raise RuntimeError(f"{self.name} departments did not synchronize within 30 seconds")

    def load_ids(self):
        # The API generates random resource IDs and returns only the event ID on
        # duplicate commands. Recover the original links from the replicated log.
        self.sync()
        cursor = 0
        while True:
            page = self.http.get(self.nodes["admission"] + "/events", headers=self.lan,
                                 params={"after": cursor}).raise_for_status().json()["items"]
            if not page:
                return
            for item in page:
                event = item["event"]
                if event["event_id"].startswith(f"ev-ui-seed-{self.name}-"):
                    self.ids[event["event_id"]] = event["resource"]["id"]
            cursor = page[-1]["seq"]

    def send(self, key, role, operation, resource=None, **body):
        command = f"ui-seed-{self.name}-{key}-{operation}"
        event = f"ev-{command}"
        if event not in self.ids:
            url = self.nodes[ROLES[role]]
            result = self.http.post(url + "/commands",
                                    headers={"Authorization": f"Bearer tok-{self.name}-{role}"},
                                    json={"command_id": command, "type": operation,
                                          "resource": resource or {}, "body": body})
            if not result.is_success:
                raise RuntimeError(f"{command} failed ({result.status_code}): {result.text}")
            data = result.json()
            if data["status"] == "duplicate":
                self.load_ids()
            else:
                self.ids[event] = data["resource"]["id"]
                self.created += 1
        return self.ids[event]


def inventory(h):
    h.send("beds", "ward_nurse", "pool.defined",
           {"id": "seed-cardio", "label": "Lits de cardiologie", "units": [f"C-{i:02}" for i in range(1, 9)]})
    h.send("beds", "ward_nurse", "escrow.granted", pool_id="seed-cardio", holder="admission", units=["C-07", "C-08"])
    if "surgery" in h.nodes:
        h.send("rooms", "or_coordinator", "pool.defined",
               {"id": "seed-bloc", "label": "Bloc opératoire", "units": ["A 08h", "A 14h", "B 08h", "B 14h"]})
    if "lab" in h.nodes:
        h.send("blood", "lab_biologist", "pool.defined",
               {"id": "seed-blood", "label": "Culots globulaires O−", "kind": "count", "quantity": 12})
    if "maternity" in h.nodes:
        h.send("maternity", "midwife", "pool.defined",
               {"id": "seed-maternity", "label": "Lits de maternité", "units": ["M-01", "M-02", "M-03", "M-04"]})
    if "pharmacy" in h.nodes:
        for key, label, qty in [("para", "Paracétamol", 180), ("asp", "Aspirine", 90), ("sal", "Sérum physiologique", 48)]:
            h.send(key, "pharmacist", "pool.defined",
                   {"id": f"seed-{key}", "label": label, "kind": "count", "quantity": qty})
            h.send(key, "pharmacist", "escrow.granted", pool_id=f"seed-{key}", holder="ward", quantity=12)


def birth(h, key, mother, family):
    given, gender, days = {16: ("Yasmine", "female", 0), 17: ("Adam", "male", 1), 18: ("Nour", "female", 2)}[key]
    born = (date.today() - timedelta(days=days)).isoformat()
    h.send(key, "midwife", "delivery.recorded",
           {"subject": mother, "status": "completed", "code": {"text": "Accouchement"}, "performedDateTime": born})
    baby = h.send(key, "midwife", "newborn.registered",
                  {"name": [{"given": [given], "family": family}], "gender": gender, "birthDate": born,
                   "extension": [{"url": "urn:nabd:mother", "valueReference": mother}]})
    if key == 18:
        h.send(key, "admission_officer", "birth.declared",
               {"subject": ref("Patient", baby), "description": "Naissance déclarée à Alger"})


def orders(h, key, visit):
    doctor = "ward_physician" if key <= 4 else "er_physician"
    request = {**visit, "intent": "order", "status": "active"}
    if "lab" in h.nodes and key in (1, 2, 3, 4, 7, 8):
        code = {"text": {2: "Hémoglobine", 3: "Glycémie", 4: "Créatinine", 8: "Ionogramme"}.get(key, "Numération sanguine")}
        lab = h.send(key, doctor, "lab.ordered", {**request, "code": code})
        link = ref("ServiceRequest", lab)
        if key <= 4:
            h.send(key, "lab_technician", "specimen.collected",
                   {"subject": visit["subject"], "type": {"text": "Sang veineux"}, "status": "available", "request": [link]})
        if key in (2, 3, 4):
            value, unit = {2: (14, "g/dL"), 3: (0.92, "g/L"), 4: (9, "mg/L")}[key]
            result = {**visit, "code": code, "basedOn": [link]}
            obs = h.send(key, "lab_technician", "lab.result.entered",
                         {**result, "status": "preliminary", "valueQuantity": {"value": value, "unit": unit}})
            if key != 3:
                h.send(key, "lab_biologist", "lab.result.verified",
                       {**result, "conclusion": "Résultat validé au laboratoire."}, observation_ids=[obs])
    if "pharmacy" in h.nodes and key in (1, 2, 3, 8):
        pool, name = ("para", "Paracétamol") if key in (1, 8) else ("asp", "Aspirine")
        med = {"medicationCodeableConcept": {"text": name}}
        rx = h.send(key, doctor, "medication.requested", {**request, **med})
        if key in (1, 2):
            h.send(key, "pharmacist", "medication.dispensed",
                   {**med, "subject": visit["subject"], "status": "completed", "quantity": {"value": 1},
                    "authorizingPrescription": [ref("MedicationRequest", rx)]}, pool_id=f"seed-{pool}", quantity=1)
    if "radiology" in h.nodes and key in (1, 7, 9, 10):
        code = {"text": "Radiographie du thorax" if key in (1, 7) else "Échographie abdominale"}
        exam = h.send(key, doctor, "imaging.requested", {**request, "code": code})
        if key in (1, 7):
            h.send(key, "radiographer", "imaging.scheduled",
                   {"participant": [{"actor": visit["subject"]}], "status": "booked",
                    "start": (datetime.now().astimezone() + timedelta(hours=key)).isoformat(),
                    "basedOn": [ref("ServiceRequest", exam)]})
    if "surgery" in h.nodes and key in (5, 6):
        operation = h.send(key, doctor, "surgery.requested",
                           {**request, "code": {"text": "Arthroscopie" if key == 5 else "Cholécystectomie"}})
        if key == 5:
            link = ref("ServiceRequest", operation)
            h.send(key, "surgeon", "consent.recorded",
                   {"patient": visit["subject"], "sourceReference": link, "category": [{"text": "Formulaire de démonstration"}]})
            h.send(key, "or_coordinator", "surgery.scheduled",
                   {"participant": [{"actor": visit["subject"]}], "status": "booked", "basedOn": [link]},
                   pool_id="seed-bloc", unit="A 08h", patient_id=visit["subject"]["reference"].split("/")[1])


def seed(h):
    inventory(h)
    for key, given, family, gender, dob in PATIENTS[h.name]:
        maternity = key in (16, 17, 18)
        clerk = "midwife" if maternity else "admission_officer"
        number = f"00000000000000{ord(h.name[-1]) - 64}{key:03}"
        pid = h.send(key, clerk, "patient.registered",
                     {"name": [{"given": [given], "family": family}], "gender": gender, "birthDate": dob,
                      "identifier": [{"system": "urn:dz:nin", "value": number}]})
        subject = ref("Patient", pid)
        h.send(key, "admission_officer", "coverage.recorded",
               {"beneficiary": subject, "status": "active", "subscriberId": f"DEMO-{h.name}-{key:03}",
                "payor": [{"display": "CASNOS" if key % 3 == 0 else "CNAS"}]})
        enc = h.send(key, clerk, "encounter.opened",
                     {"subject": subject, "status": "in-progress", "class": {"code": "IMP" if maternity else "EMER"}})
        visit = {"subject": subject, "encounter": ref("Encounter", enc)}
        staff = "midwife" if maternity else "er_physician"
        h.send(key, staff, "vitals.recorded",
               {**visit, "code": {"text": "Heart rate"}, "valueQuantity": {"value": 68 + key * 7 % 30, "unit": "/min"},
                "status": "final"})
        if maternity:
            h.send(key, staff, "bed.assigned", pool_id="seed-maternity", unit=f"M-{key - 15:02}", patient_id=pid)
            birth(h, key, subject, family)
            continue

        h.send(key, staff, "note.added",
               {**visit, "status": "completed", "payload": [{"contentString": "Entretien d’accueil réalisé. Dossier de démonstration."}]})
        if key <= 6:
            ward = key <= 4
            h.send(key, staff, "encounter.transferred", {"id": enc, "class": {"code": "IMP"}},
                   to_department="ward" if ward else "surgery",
                   handover_note="Accueil en cardiologie." if ward else "Transmission au bloc opératoire.")
            if ward:
                h.send(key, "ward_nurse", "bed.assigned", pool_id="seed-cardio", unit=f"C-{key:02}", patient_id=pid)
        if key in (14, 15):
            h.send(key, staff, "encounter.discharged", {"id": enc})
        orders(h, key, visit)
        if key == 8:
            dest = "H-B" if h.name == "H-A" else "H-A"
            h.send(key, staff, "referral.requested",
                   {"for": subject, "intent": "order", "description": "Transfert pour avis spécialisé"},
                   to_org=dest, purpose="referral", summary="Demande de transfert de démonstration.",
                   include=[f"Encounter/{enc}"])
    print(f"{h.name}: {h.created} new commands", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scenarios", action="store_true",
                        help="Add conflicts and review examples, briefly isolating the local H-A gateway")
    args = parser.parse_args()
    with httpx.Client(timeout=20, trust_env=False) as http:
        hospitals = [Hospital(http, name) for name in PATIENTS]
        for hospital in hospitals:
            hospital.load_ids()
        for hospital in hospitals:
            seed(hospital)
        if args.scenarios:
            from scripts.seed_scenarios import scenarios
            scenarios(*hospitals)
        for h in hospitals:
            count = h.sync()
            print(f"{h.name}: {count} events synchronized across {len(h.nodes)} departments")


if __name__ == "__main__":
    main()
