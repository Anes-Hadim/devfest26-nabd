"""Regenerate the operations tables in docs/OPERATIONS.md from the catalog.

    python scripts/catalog_doc.py

Only the text between the `generated` markers changes, so the tables can never
disagree with what the code enforces.
"""
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from nabd.shared.catalog import CATALOG, DEPARTMENTS, READ_SCOPES, ROLES  # noqa: E402

DOC = os.path.join(ROOT, "docs", "OPERATIONS.md")
START, END = "<!-- generated:start -->", "<!-- generated:end -->"

OFFLINE = {
    "APPEND": "always, even with every cable cut",
    "OWNER": "yes, in the department that owns the record; others see a dated copy",
    "ESCROW": "yes, within the beds, slots or stock this department holds",
    "HOLD": "recorded as pending; finished by the gateway or a person later",
}

# who receives the work next (the handoff), when there is one
NEXT = {
    "patient.registered": "ER care team (encounter)", "encounter.opened": "triage, then the care team",
    "encounter.transferred": "the receiving department becomes the owner",
    "encounter.arrived": "receiving care team", "transport.departed": "receiving hospital's admissions",
    "coverage.recorded": "—", "encounter.discharged": "admissions (bed freed), the patient's doctor",
    "discharge.summary.issued": "the patient and their doctor", "death.certified": "admissions office (declaration)",
    "birth.declared": "commune's civil registrar (outside the system)",
    "death.declared": "commune's civil registrar (outside the system)",
    "appointment.scheduled": "the department performing the visit",
    "lab.ordered": "lab worklist", "specimen.collected": "lab", "specimen.sent": "lab (ownership moves)",
    "lab.result.entered": "biologist (four-eyes validation)", "lab.result.verified": "requesting care team",
    "blood.requested": "lab / blood bank worklist", "blood.crossmatched": "biologist (issue)",
    "blood.issued": "requesting team (operating room, ward)",
    "medication.requested": "pharmacy worklist", "medication.dispensed": "ward (administration)",
    "surgery.requested": "operating-room coordinator", "consent.recorded": "operating-room checklist",
    "consent.refused": "surgeon (the operating room cannot be booked)",
    "surgery.scheduled": "surgical team", "surgery.readiness.recorded": "surgeon",
    "imaging.requested": "radiology worklist", "imaging.scheduled": "radiographer",
    "imaging.report.released": "requesting care team", "delivery.recorded": "admissions office (birth declaration)",
    "newborn.registered": "admissions office (declaration within 5 days)",
    "referral.requested": "gateway, then the receiving hospital's admissions",
    "escrow.granted": "the department receiving the quota", "identity.merge.proposed": "admission officer (decision)",
}


def department_of(spec):
    depts = {ROLES[r] for r in spec.roles if ROLES.get(r) in DEPARTMENTS}
    return ", ".join(sorted(depts)) or "gateway"


def table() -> str:
    out = ["### Operations by department", "",
           "| Department | Operation | What it does | Who may do it | Works during an outage? | Next owner |",
           "|---|---|---|---|---|---|"]
    rows = sorted(CATALOG.values(), key=lambda s: (department_of(s), s.type))
    for s in rows:
        out.append(f"| {department_of(s)} | `{s.type}` | {s.description} | {', '.join(sorted(s.roles))} "
                   f"| {s.safety}: {OFFLINE[s.safety]} | {NEXT.get(s.type, '—')} |")
    out += ["", f"{len(CATALOG)} operations. Rule names: APPEND never conflicts; OWNER has one owning department; "
                "ESCROW spends only reserved units; HOLD waits for agreement or a person.", "",
            "### Roles: where they work and what they may read", "",
            "| Role | Works in | May read |", "|---|---|---|"]
    for role, dept in ROLES.items():
        out.append(f"| {role} | {dept} | {', '.join(sorted(READ_SCOPES.get(role, []))) or 'no record (counts only)'} |")
    return "\n".join(out)


if __name__ == "__main__":
    text = open(DOC).read()
    a, b = text.index(START) + len(START), text.index(END)
    open(DOC, "w").write(text[:a] + "\n" + table() + "\n" + text[b:])
    print(f"updated {os.path.relpath(DOC, ROOT)}: {len(CATALOG)} operations, {len(ROLES)} roles")
