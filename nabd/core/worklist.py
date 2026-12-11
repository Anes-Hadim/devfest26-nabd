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
import time

from nabd.shared.organisation import DEFAULT

# order event -> (department doing the work, steps in order: (resource type, label))
FLOWS: dict[str, tuple[str, list[tuple[str, str]]]] = {
    "lab.ordered": ("lab", [("Specimen", "specimen collected"), ("Observation", "result entered"),
                            ("DiagnosticReport", "result verified and released")]),
    "imaging.requested": ("radiology", [("Appointment", "exam scheduled"), ("DiagnosticReport", "report released")]),
    "surgery.requested": ("surgery", [("Consent", "consent signed"), ("Appointment", "operating room booked"),
                                      ("Task", "readiness recorded")]),
    "blood.requested": ("lab", [("Observation", "cross-match done"), ("SupplyDelivery", "blood units issued")]),
    # administration: civil-status declarations with a legal deadline
    "newborn.registered": ("admission", [("DocumentReference", "birth declared to the civil registrar")]),
    "death.certified": ("admission", [("DocumentReference", "death declared to the civil registrar")]),
    "medication.requested": ("pharmacy", [("MedicationDispense", "dispensed by the pharmacy"),
                                          ("MedicationAdministration", "given to the patient")]),
}


# Legal deadlines (civil status code, Ordonnance 70-20):
# * birth, art. 61 as amended by Law 14-08 (2014): 5 days (20 in the southern wilayas); the day of delivery
#   is not counted; a deadline ending on a weekend or public holiday moves to the next working day;
# * death, art. 79: 24 hours.
DEADLINE_H = {"newborn.registered": 5 * 24, "death.certified": 24}
CIVIL = {"birth_days": 5, "holidays": [], "weekend": (4, 5)}  # Friday, Saturday; set from config/<hospital>.json
FIXED_HOLIDAYS = {(1, 1), (1, 12), (5, 1), (7, 5), (11, 1)}   # New Year, Yennayer, Labour, Independence, Revolution


def birth_deadline(birth_date: str, days: int | None = None, holidays=None, weekend=None) -> float:
    """End of the last day to declare a birth born on `birth_date` (YYYY-MM-DD), local time."""
    import datetime as dt
    days = CIVIL["birth_days"] if days is None else days
    extra = {dt.date.fromisoformat(h) for h in (CIVIL["holidays"] if holidays is None else holidays)}
    weekend = CIVIL["weekend"] if weekend is None else weekend
    d = dt.date.fromisoformat(birth_date[:10]) + dt.timedelta(days=days)  # delivery day not counted
    while d.weekday() in weekend or (d.month, d.day) in FIXED_HOLIDAYS or d in extra:
        d += dt.timedelta(days=1)
    return dt.datetime.combine(d, dt.time(23, 59, 59)).timestamp()


def latest_consent(store, request_ref: str) -> dict | None:
    """The most recent consent decision attached to an order (permit or deny, and whether it was an emergency)."""
    rows = [json.loads(r["data"]) for r in _linked(store, "Consent", request_ref, None)]
    if not rows:
        return None
    c = max(rows, key=lambda x: x.get("meta", {}).get("lastUpdated", ""))
    return {"decision": (c.get("provision") or {}).get("type", "permit"),
            "emergency": any("art. 344" in (k.get("text") or "") for k in c.get("category", []))}


def _ms(hlc: str | None) -> int | None:
    try:
        return int(str(hlc).split(".")[0])
    except (ValueError, TypeError):
        return None


def _linked(store, rtype: str, ref: str, patient: str | None) -> list[dict]:
    q = "SELECT rid, status, data, owner FROM resources WHERE rtype=? AND data LIKE ?"
    args = [rtype, f'%"{ref}"%']
    if patient:
        q += " AND (patient=? OR patient IS NULL)"; args.append(patient)
    return [dict(r) for r in store.db.execute(q, args)]


def _label(res: dict) -> str | None:
    for k in ("code", "medicationCodeableConcept"):
        if isinstance(res.get(k), dict):
            return res[k].get("text") or next((c.get("display") for c in res[k].get("coding", [])), None)
    if isinstance(res.get("type"), dict):
        return res["type"].get("text")
    if res.get("resourceType") == "Patient" and res.get("name"):
        n = res["name"][0]
        return " ".join(n.get("given", []) + [n.get("family", "")]).strip() or None
    return None


# --------------------------------------------------------------- administration
COUNTED = {"encounter.opened": "admissions", "encounter.discharged": "discharges", "delivery.recorded": "births",
           "death.certified": "deaths", "referral.requested": "referrals_sent", "encounter.arrived": "arrivals",
           "surgery.scheduled": "operations_booked", "lab.result.verified": "lab_results_released",
           "imaging.report.released": "imaging_reports", "medication.dispensed": "dispensings",
           "blood.issued": "blood_issues"}


def activity(store, since_s: float, until_s: float) -> dict:
    """Counts only, never names: what a hospital manager needs for the activity report."""
    counts = dict.fromkeys(COUNTED.values(), 0)
    for r in store.db.execute("SELECT type, hlc FROM events WHERE applied=1"):
        ms = _ms(r["hlc"])
        if r["type"] in COUNTED and ms and since_s * 1000 <= ms < until_s * 1000:
            counts[COUNTED[r["type"]]] += 1
    beds, stock = [], []
    for p in store.pools():
        if p["kind"] == "units":
            used = sum(1 for u in p["units"].values() if u["state"] == "occupied")
            beds.append({"pool": p["label"] or p["pool_id"], "owner": p["owner"], "occupied": used,
                         "total": len(p["units"])})
        else:
            held = sum(g["remaining"] for g in store.grants() if g["pool_id"] == p["pool_id"] and g["status"] == "active")
            stock.append({"item": p["label"] or p["pool_id"], "owner": p["owner"], "in_store": p["quantity"],
                          "reserved_in_departments": held})
    open_orders: dict[str, int] = {}
    overdue = 0
    for o in orders(store, "gateway"):  # every order type; only counts leave this function
        if not o["done"]:
            open_orders[o["performed_by"]] = open_orders.get(o["performed_by"], 0) + 1
    for t in DEADLINE_H:
        for row in store.db.execute("SELECT r.* FROM resources r JOIN events e ON e.rid=r.rid AND e.rtype=r.rtype "
                                    "WHERE e.type=? AND e.applied=1", (t,)):
            overdue += bool(order_progress(store, t, dict(row), "gateway").get("overdue"))
    inpatients = store.db.execute("SELECT COUNT(*) FROM resources WHERE rtype='Encounter' "
                                  "AND COALESCE(status,'') IN ('in-progress','arrived')").fetchone()[0]
    return {"from": since_s, "to": until_s, "counts": counts, "patients_in_hospital": inpatients, "beds": beds,
            "stock": stock, "open_orders_by_department": open_orders, "declarations_overdue": overdue}


def order_progress(store, order_type: str, row: dict, role: str, org=DEFAULT) -> dict:
    dept, steps = FLOWS[order_type]
    dept = org.route(order_type, dept)  # a hospital may send an order to another department
    res = json.loads(row["data"])
    ref = f"{res['resourceType']}/{res['id']}"
    progress, next_step = [], None
    for rtype, label in steps:
        found = _linked(store, rtype, ref, row.get("patient"))
        step = {"step": label, "done": bool(found)}
        if rtype == "Consent" and found:
            consent = latest_consent(store, ref)
            step |= consent
            if consent["decision"] == "deny":
                step |= {"done": False, "step": "consent: the patient refused (signed declaration on file)"}
        if found and org.can_read(role, rtype):  # minimum necessary: detail only if the role may read it
            step["items"] = [{"ref": f"{rtype}/{f['rid']}", "status": f["status"], "by": f["owner"]} for f in found]
        if not step["done"] and next_step is None:
            next_step = step["step"]
        progress.append(step)
    out_deadline = {}
    if order_type == "newborn.registered" and res.get("birthDate"):
        due = birth_deadline(res["birthDate"])
        out_deadline = {"due_by": int(due), "overdue": next_step is not None and time.time() > due}
    elif order_type in DEADLINE_H and _ms(res.get("meta", {}).get("lastUpdated")):
        due = _ms(res["meta"]["lastUpdated"]) / 1000 + DEADLINE_H[order_type] * 3600
        out_deadline = {"due_by": int(due), "overdue": next_step is not None and time.time() > due}
    return out_deadline | {"order": {"type": order_type, "ref": ref, "what": _label(res), "patient": row.get("patient"),
                      "status": res.get("status"), "ordered_by": row["owner"],
                      "ordered_at": res.get("meta", {}).get("lastUpdated")},
            "performed_by": dept, "progress": progress, "next_step": next_step, "done": next_step is None}


def orders(store, role: str, patient: str | None = None, org=DEFAULT) -> list[dict]:
    out = []
    for order_type in FLOWS:
        rows = store.db.execute(
            "SELECT r.* FROM resources r JOIN events e ON e.rid=r.rid AND e.rtype=r.rtype "
            "WHERE e.type=? AND e.applied=1" + (" AND r.patient=?" if patient else "") + " ORDER BY e.hlc",
            [order_type] + ([patient] if patient else []))
        for row in rows:
            if org.can_read(role, row["rtype"]):
                out.append(order_progress(store, order_type, dict(row), role, org))
    return out


def worklist(store, department: str, role: str, include_done: bool = False, org=DEFAULT) -> dict:
    all_orders = orders(store, role, org=org)
    to_do = [o for o in all_orders if o["performed_by"] == department and (include_done or not o["done"])]
    mine = [o for o in all_orders if o["order"]["ordered_by"] == department and (include_done or not o["done"])]
    patients = []
    if org.can_read(role, "Encounter"):
        for r in store.db.execute("SELECT data FROM resources WHERE rtype='Encounter' AND owner=? "
                                  "AND COALESCE(status,'') NOT IN ('finished','cancelled')", (department,)):
            e = json.loads(r["data"])
            patients.append({"encounter": f"Encounter/{e['id']}", "patient": (e.get("subject") or {}).get("reference"),
                             "status": e.get("status"), "since": e.get("meta", {}).get("lastUpdated")})
    held = []
    if org.can_read(role, "Task"):
        held = [{"ref": f"Task/{r['rid']}", "what": json.loads(r["data"]).get("description")}
                for r in store.db.execute("SELECT rid, data FROM resources WHERE rtype='Task' AND status='requested' "
                                          "AND owner=?", (department,))]
    return {"department": department, "to_do": to_do, "my_orders": mine, "patients_here": patients, "held": held}
