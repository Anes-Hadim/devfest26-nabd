"""The hospital operations catalog: THE schema both teams build on.

Every operation in the hospital is an *event type* listed here. Adding an
operation (maternity, dialysis, blood bank...) = adding one entry; the
department service, replication, RBAC and audit pick it up automatically.

Each entry says:
  resource   FHIR R4 resourceType the event creates or updates
  op         "create" | "update"
  safety     how the operation behaves when the network is partitioned:
     APPEND  never conflicts (new resource each time) -> always allowed offline
     OWNER   one department owns each instance -> only the owner writes it,
             others read a dated copy and their requests queue in the log
     ESCROW  scarce resource (bed, OR slot, drug stock) -> spend only units
             you hold (own free units, or a quota granted to you), so two
             departments can never double-book, even offline
     HOLD    cannot be safely confirmed locally (sharing outside the
             hospital, merging identities) -> recorded as pending, finalized
             later by a human or the gateway
  roles      roles allowed to emit it (department is checked too: a role only
             acts on its own department's node)
  transfers  for updates: the event hands ownership of the instance to
             body["to_department"] (a clinical handover = ownership transfer)
"""
from __future__ import annotations

from dataclasses import dataclass, field

APPEND, OWNER, ESCROW, HOLD = "APPEND", "OWNER", "ESCROW", "HOLD"

DEPARTMENTS: dict[str, str] = {
    "admission": "Admission & emergency intake",
    "ward": "Inpatient wards & beds",
    "lab": "Laboratory",
    "pharmacy": "Pharmacy",
    "surgery": "Operating theatre",
    "radiology": "Radiology",
}

# role -> department the role works in
ROLES: dict[str, str] = {
    "admission_officer": "admission",
    "er_nurse": "admission",
    "er_physician": "admission",
    "ward_nurse": "ward",
    "ward_physician": "ward",
    "lab_technician": "lab",
    "lab_biologist": "lab",
    "pharmacist": "pharmacy",
    "surgeon": "surgery",
    "or_coordinator": "surgery",
    "radiographer": "radiology",
    "radiologist": "radiology",
    "gateway": "*",  # the hospital's peer gateway (a service account)
    "privacy_officer": "governance",  # reviews emergency access; works on no department node
}

PHYSICIANS = {"er_physician", "ward_physician", "surgeon"}
CLINICAL = PHYSICIANS | {"er_nurse", "ward_nurse"}


@dataclass(frozen=True)
class EventSpec:
    type: str
    resource: str
    op: str
    safety: str
    roles: frozenset
    transfers: bool = False
    description: str = ""


def _spec(type_, resource, op, safety, roles, description, transfers=False):
    return EventSpec(type_, resource, op, safety, frozenset(roles), transfers, description)


CATALOG: dict[str, EventSpec] = {s.type: s for s in [
    # ---- Admission / emergency intake ---------------------------------
    _spec("patient.registered", "Patient", "create", OWNER, {"admission_officer", "er_nurse"},
          "Identify or register a patient (provisional id if offline)."),
    _spec("patient.updated", "Patient", "update", OWNER, {"admission_officer"},
          "Correct demographics; also used to confirm an identity merge (Patient.link)."),
    _spec("encounter.opened", "Encounter", "create", OWNER, {"admission_officer", "er_nurse", "er_physician"},
          "Record the admission / emergency visit."),
    _spec("encounter.transferred", "Encounter", "update", OWNER,
          {"admission_officer", "er_physician", "ward_physician", "ward_nurse", "surgeon"},
          "Hand the encounter over to the team responsible for care (ownership moves). "
          "body.handover_note adds a handover note, e.g. surgery -> ward post-operative care.", transfers=True),
    _spec("encounter.discharged", "Encounter", "update", OWNER, {"ward_physician", "er_physician"},
          "Discharge the patient. body.pool_id + body.unit also free the bed, in the same transaction."),
    _spec("appointment.scheduled", "Appointment", "create", OWNER, {"admission_officer"},
          "Schedule a visit or procedure."),
    _spec("triage.recorded", "Observation", "create", APPEND, {"er_nurse", "er_physician"},
          "Emergency triage level and vitals at intake."),
    # ---- Clinical documentation (any care team) ------------------------
    _spec("vitals.recorded", "Observation", "create", APPEND, CLINICAL, "Vital signs."),
    _spec("note.added", "Communication", "create", APPEND, CLINICAL | {"lab_biologist", "radiologist"},
          "Clinical note / care event."),
    # ---- Beds, stock, OR slots: escrow --------------------------------
    _spec("pool.defined", "nabd:Pool", "create", OWNER, {"ward_nurse", "pharmacist", "or_coordinator"},
          "Define a pool of scarce units (beds, OR slots) or a counted stock item."),
    _spec("stock.received", "nabd:Pool", "update", ESCROW, {"pharmacist"}, "Add stock to a counted pool."),
    _spec("escrow.granted", "nabd:Grant", "create", ESCROW, {"ward_nurse", "pharmacist", "or_coordinator"},
          "Pool owner reserves units/quantity for another department to use offline."),
    _spec("escrow.returned", "nabd:Grant", "update", ESCROW, CLINICAL | {"admission_officer"},
          "Holder gives unused reserved units back."),
    _spec("bed.assigned", "nabd:Pool", "update", ESCROW, {"ward_nurse", "admission_officer", "er_nurse"},
          "Put a patient in a bed (own free bed or one reserved for you)."),
    _spec("bed.released", "nabd:Pool", "update", ESCROW, {"ward_nurse", "admission_officer", "er_nurse"},
          "Free a bed."),
    # ---- Laboratory ----------------------------------------------------
    _spec("lab.ordered", "ServiceRequest", "create", OWNER, PHYSICIANS, "Order a lab test."),
    _spec("specimen.collected", "Specimen", "create", OWNER, {"lab_technician", "ward_nurse", "er_nurse"},
          "Track a specimen."),
    _spec("specimen.sent", "Specimen", "update", OWNER, {"ward_nurse", "er_nurse"},
          "Send a specimen taken on the ward to the lab (the lab becomes its owner).", transfers=True),
    _spec("specimen.status.updated", "Specimen", "update", OWNER, {"lab_technician"},
          "Specimen received / in process / rejected (body reason in resource.note)."),
    _spec("lab.result.entered", "Observation", "create", OWNER, {"lab_technician"},
          "Preliminary result entered by a technician."),
    _spec("lab.result.verified", "DiagnosticReport", "create", OWNER, {"lab_biologist"},
          "Biologist verifies and releases the result to the requesting team (4-eyes rule)."),
    # ---- Pharmacy ------------------------------------------------------
    _spec("medication.requested", "MedicationRequest", "create", OWNER, PHYSICIANS, "Prescription."),
    _spec("medication.dispensed", "MedicationDispense", "create", ESCROW, {"pharmacist"},
          "Dispense from pharmacy stock."),
    _spec("medication.administered", "MedicationAdministration", "create", ESCROW, {"ward_nurse", "er_nurse"},
          "Administer from the ward's reserved stock (works while pharmacy is offline)."),
    # ---- Surgery -------------------------------------------------------
    _spec("surgery.requested", "ServiceRequest", "create", OWNER, PHYSICIANS, "Request a procedure."),
    _spec("surgery.scheduled", "Appointment", "create", ESCROW, {"or_coordinator"},
          "Book an operating-room slot (escrow unit)."),
    _spec("surgery.readiness.recorded", "Task", "create", OWNER, {"or_coordinator", "surgeon"},
          "Pre-op checklist / room readiness."),
    # ---- Radiology -----------------------------------------------------
    _spec("imaging.requested", "ServiceRequest", "create", OWNER, PHYSICIANS, "Request an imaging exam."),
    _spec("imaging.scheduled", "Appointment", "create", OWNER, {"radiographer"}, "Schedule the exam."),
    _spec("imaging.status.updated", "Appointment", "update", OWNER, {"radiographer"},
          "Exam status: arrived, in progress (checked-in), done (fulfilled), no-show."),
    _spec("imaging.report.released", "DiagnosticReport", "create", OWNER, {"radiologist"},
          "Report + imaging summary available to authorized staff."),
    # ---- Holds (need peers or a human) ---------------------------------
    _spec("referral.requested", "Task", "create", HOLD, PHYSICIANS,
          "Share a referral package with another hospital (gateway publishes it)."),
    _spec("identity.merge.proposed", "Task", "create", HOLD, {"admission_officer"},
          "Two records may be the same person; a human must decide."),
    _spec("hold.resolved", "Task", "update", HOLD, {"gateway", "admission_officer"},
          "Gateway/human finalizes a held operation (completed / rejected)."),
]}

# Minimum-necessary read access: role -> resource types it may read.
_CLIN_READ = {"Patient", "Encounter", "Observation", "Communication", "ServiceRequest", "Specimen",
              "DiagnosticReport", "MedicationRequest", "MedicationDispense", "MedicationAdministration",
              "Appointment", "Task", "nabd:Pool", "nabd:Grant"}
READ_SCOPES: dict[str, set[str]] = {
    "admission_officer": {"Patient", "Encounter", "Appointment", "Task", "nabd:Pool", "nabd:Grant"},
    "er_nurse": _CLIN_READ, "er_physician": _CLIN_READ, "ward_nurse": _CLIN_READ,
    "ward_physician": _CLIN_READ, "surgeon": _CLIN_READ,
    "lab_technician": {"Patient", "ServiceRequest", "Specimen", "Observation", "DiagnosticReport"},
    "lab_biologist": {"Patient", "ServiceRequest", "Specimen", "Observation", "DiagnosticReport", "Communication"},
    "pharmacist": {"Patient", "Encounter", "MedicationRequest", "MedicationDispense",
                   "MedicationAdministration", "nabd:Pool", "nabd:Grant"},
    "or_coordinator": {"Patient", "Encounter", "ServiceRequest", "Appointment", "Task", "nabd:Pool", "nabd:Grant"},
    "radiographer": {"Patient", "ServiceRequest", "Appointment", "DiagnosticReport"},
    "radiologist": {"Patient", "ServiceRequest", "Appointment", "DiagnosticReport", "Observation", "Communication"},
    "gateway": _CLIN_READ,
}


def can_emit(role: str, event_type: str) -> bool:
    spec = CATALOG.get(event_type)
    return bool(spec) and role in spec.roles


def can_read(role: str, resource_type: str) -> bool:
    return resource_type in READ_SCOPES.get(role, set())
