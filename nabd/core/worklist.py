"""Worklists and order status, computed from the department's own copy.

An order (lab test, imaging exam, procedure, prescription) is followed by the
resources that point back at it (`basedOn`, `request`, `authorizingPrescription`,
...). We find them by their reference, so any FHIR field name works.

* The department that does the work sees what is waiting for it
  (`GET /worklist`): the lab sees tests without a released result.
* The department that asked sees how far its orders got (`GET /worklist` on
  the ward or ER, and `GET /orders/status?patient=`): this is how care staff
  see pharmacy fulfilment and lab, imaging and surgery progress.

Nothing here writes: it is a read over data the node already holds, so it works
offline; a step done in a department we have not heard from yet shows as not
done, and the reply carries the freshness of what it read.
"""
from __future__ import annotations

import json

from nabd.shared.catalog import can_read

# order event -> (department doing the work, steps in order: (resource type, label))
FLOWS: dict[str, tuple[str, list[tuple[str, str]]]] = {
    "lab.ordered": ("lab", [("Specimen", "specimen collected"), ("Observation", "result entered"),
                            ("DiagnosticReport", "result verified and released")]),
    "imaging.requested": ("radiology", [("Appointment", "exam scheduled"), ("DiagnosticReport", "report released")]),
    "surgery.requested": ("surgery", [("Appointment", "operating room booked"), ("Task", "readiness recorded")]),
    "medication.requested": ("pharmacy", [("MedicationDispense", "dispensed by the pharmacy"),
                                          ("MedicationAdministration", "given to the patient")]),
}


def _linked(store, rtype: str, ref: str, patient: str | None) -> list[dict]:
    q = "SELECT rid, status, data, owner FROM resources WHERE rtype=? AND data LIKE ?"
    args = [rtype, f'%"{ref}"%']
    if patient:
        q += " AND patient=?"; args.append(patient)
    return [dict(r) for r in store.db.execute(q, args)]


def _label(res: dict) -> str | None:
    for k in ("code", "medicationCodeableConcept"):
        if isinstance(res.get(k), dict):
            return res[k].get("text") or next((c.get("display") for c in res[k].get("coding", [])), None)
    return None


def order_progress(store, order_type: str, row: dict, role: str) -> dict:
    dept, steps = FLOWS[order_type]
    res = json.loads(row["data"])
    ref = f"{res['resourceType']}/{res['id']}"
    progress, next_step = [], None
    for rtype, label in steps:
        found = _linked(store, rtype, ref, row.get("patient"))
        step = {"step": label, "done": bool(found)}
        if found and can_read(role, rtype):  # minimum necessary: detail only if the role may read it
            step["items"] = [{"ref": f"{rtype}/{f['rid']}", "status": f["status"], "by": f["owner"]} for f in found]
        if not found and next_step is None:
            next_step = label
        progress.append(step)
    return {"order": {"type": order_type, "ref": ref, "what": _label(res), "patient": row.get("patient"),
                      "status": res.get("status"), "ordered_by": row["owner"],
                      "ordered_at": res.get("meta", {}).get("lastUpdated")},
            "performed_by": dept, "progress": progress, "next_step": next_step, "done": next_step is None}


def orders(store, role: str, patient: str | None = None) -> list[dict]:
    out = []
    for order_type in FLOWS:
        rows = store.db.execute(
            "SELECT r.* FROM resources r JOIN events e ON e.rid=r.rid AND e.rtype=r.rtype "
            "WHERE e.type=? AND e.applied=1" + (" AND r.patient=?" if patient else "") + " ORDER BY e.hlc",
            [order_type] + ([patient] if patient else []))
        for row in rows:
            if can_read(role, row["rtype"]):
                out.append(order_progress(store, order_type, dict(row), role))
    return out


def worklist(store, department: str, role: str, include_done: bool = False) -> dict:
    all_orders = orders(store, role)
    to_do = [o for o in all_orders if o["performed_by"] == department and (include_done or not o["done"])]
    mine = [o for o in all_orders if o["order"]["ordered_by"] == department and (include_done or not o["done"])]
    patients = []
    if can_read(role, "Encounter"):
        for r in store.db.execute("SELECT data FROM resources WHERE rtype='Encounter' AND owner=? "
                                  "AND COALESCE(status,'') NOT IN ('finished','cancelled')", (department,)):
            e = json.loads(r["data"])
            patients.append({"encounter": f"Encounter/{e['id']}", "patient": (e.get("subject") or {}).get("reference"),
                             "status": e.get("status"), "since": e.get("meta", {}).get("lastUpdated")})
    held = []
    if can_read(role, "Task"):
        held = [{"ref": f"Task/{r['rid']}", "what": json.loads(r["data"]).get("description")}
                for r in store.db.execute("SELECT rid, data FROM resources WHERE rtype='Task' AND status='requested' "
                                          "AND owner=?", (department,))]
    return {"department": department, "to_do": to_do, "my_orders": mine, "patients_here": patients, "held": held}
