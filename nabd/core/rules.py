"""Turn a user's command into an event: access control, ids, domain checks.

Store.apply() holds the rules that must be identical on every replica
(ownership, versions, escrow). This module holds rules that only make sense
where the command is typed: who the user is, minting ids, filling defaults.
"""
from __future__ import annotations

import json

from fastapi import HTTPException

from nabd.shared.catalog import CATALOG, HOLD
from nabd.shared.organisation import DEFAULT
from nabd.shared.events import Command
from nabd.shared.util import match_key, new_id

ID_PREFIX = {
    "Patient": "pat", "Encounter": "enc", "Observation": "obs", "Communication": "com",
    "ServiceRequest": "sr", "Specimen": "spc", "DiagnosticReport": "dr", "MedicationRequest": "mrq",
    "MedicationDispense": "mdp", "MedicationAdministration": "mad", "Appointment": "apt", "Task": "tsk",
    "nabd:Pool": "pool", "nabd:Grant": "grant", "Procedure": "prc", "Consent": "cns", "Composition": "cmp",
    "DocumentReference": "doc", "SupplyDelivery": "sup", "Coverage": "cov",
}

REQUIRED = {
    "Patient": ["name"],
    "Encounter": ["subject"],
    "Observation": ["code", "subject"],
    "Communication": ["subject", "payload"],
    "ServiceRequest": ["code", "subject"],
    "Specimen": ["subject", "type"],
    "DiagnosticReport": ["code", "subject"],
    "MedicationRequest": ["medicationCodeableConcept", "subject"],
    "MedicationDispense": ["medicationCodeableConcept", "subject"],
    "MedicationAdministration": ["medicationCodeableConcept", "subject"],
    "Appointment": ["participant"],
    "Task": ["for"],
    "Procedure": ["subject"],
    "Consent": ["patient"],
    "Composition": ["subject"],
    "DocumentReference": ["subject"],
    "SupplyDelivery": ["patient"],
    "Coverage": ["beneficiary"],
}


def build_event(cmd: Command, user: dict, ctx) -> dict:
    spec = CATALOG.get(cmd.type)
    if not spec:
        raise HTTPException(400, f"unknown operation {cmd.type}")
    role = user["role"]
    org = getattr(ctx, "org", DEFAULT)
    if not org.can_emit(role, cmd.type):
        raise HTTPException(403, f"role {role} may not perform {cmd.type}")
    if org.department_of(role) not in ("*", ctx.department):
        raise HTTPException(403, f"role {role} works in {org.department_of(role)}, not on the {ctx.department} node")

    res = dict(cmd.resource)
    res["resourceType"] = spec.resource
    body = dict(cmd.body)
    base_version = None

    if spec.op == "create":
        res["id"] = res.get("id") if cmd.type == "pool.defined" and res.get("id") else \
            new_id(f"{ctx.hospital}-{ID_PREFIX.get(spec.resource, 'res')}")
        missing = [f for f in REQUIRED.get(spec.resource, []) if f not in res]
        if missing:
            raise HTTPException(422, f"{spec.resource} needs {missing}")
    else:
        if spec.resource.startswith("nabd:"):
            # escrow updates carry their target in body
            res["id"] = body.get("pool_id") or body.get("grant_id") or ""
        else:
            if "id" not in res:
                raise HTTPException(422, "update needs resource.id")
            cur = ctx.store.get(spec.resource, res["id"])
            if not cur:
                raise HTTPException(404, f"{spec.resource}/{res['id']} not found on this node")
            # Optimistic concurrency: a UI should send the version it displayed.
            base_version = str(body.pop("base_version", cur["version"]))

    # ---- operation-specific rules ------------------------------------------
    if cmd.type == "newborn.registered":
        mother = next((e for e in res.get("extension", []) if e.get("url") == "urn:nabd:mother"), None)
        if not mother or not str((mother.get("valueReference") or {}).get("reference", "")).startswith("Patient/"):
            raise HTTPException(422, "a newborn needs extension urn:nabd:mother -> Patient/<mother id>")

    if cmd.type in ("encounter.arrived", "transport.departed"):
        res.setdefault("status", "in-progress")

    if cmd.type == "consent.recorded" and body.get("emergency"):
        # Law 18-11, art. 344: in an emergency the professional must give care even without consent.
        if not str(body.get("reason", "")).strip():
            raise HTTPException(422, "an emergency without consent needs body.reason (Law 18-11, art. 344)")
        res["category"] = [{"text": "Emergency care without consent (Law 18-11, art. 344)"}] + list(res.get("category", []))
        res["note"] = [{"text": str(body["reason"])}]
    if cmd.type in ("consent.recorded", "consent.refused"):
        res.setdefault("status", "active")
        res["provision"] = {"type": "deny" if cmd.type == "consent.refused" else "permit"}

    if cmd.type == "surgery.scheduled":
        from nabd.core.worklist import latest_consent
        for ref in res.get("basedOn", []):
            r = str((ref or {}).get("reference", ""))
            if r.startswith("ServiceRequest/") and (latest_consent(ctx.store, r) or {}).get("decision") == "deny":
                raise HTTPException(409, "the patient refused this procedure (signed refusal on file, Law 18-11 "
                                         "art. 344): record a new consent or an emergency decision first")

    if cmd.type in ("birth.declared", "death.declared", "death.certified"):
        res.setdefault("status", "current")
        res.setdefault("type", {"text": cmd.type.replace(".", " ")})

    if cmd.type in ("patient.registered", "newborn.registered"):
        ids = list(res.get("identifier", []))
        for ident in list(ids):
            if ident.get("system") in ("urn:dz:nin", "urn:dz:chifa") and ident.get("value"):
                ids.append({"system": "urn:nabd:match", "value": match_key(ident["value"], ctx.match_secret)})
        ids.append({"system": f"urn:nabd:local:{ctx.hospital}", "value": res["id"]})
        res["identifier"] = ids
        res.setdefault("active", True)

    if cmd.type == "patient.updated" and "identifier" in res:
        # a NIN added later (provisional record) becomes matchable like one given at registration
        ids = [i for i in res["identifier"] if i.get("system") != "urn:nabd:match"]
        for ident in list(ids):
            if ident.get("system") in ("urn:dz:nin", "urn:dz:chifa") and ident.get("value"):
                ids.append({"system": "urn:nabd:match", "value": match_key(ident["value"], ctx.match_secret)})
        res["identifier"] = ids

    if cmd.type == "lab.result.verified":
        obs_ids = body.get("observation_ids") or []
        if not obs_ids:
            raise HTTPException(422, "observation_ids required")
        for oid in obs_ids:
            obs = ctx.store.get("Observation", oid)
            if not obs:
                raise HTTPException(404, f"Observation/{oid} not found")
            author = next((t["code"] for t in json.loads(obs["data"])["meta"]["tag"]
                           if t["system"] == "urn:nabd:author"), None)
            if author == user["user_id"]:
                raise HTTPException(409, "four-eyes rule: the person who entered a result cannot verify it")
        res["result"] = [{"reference": f"Observation/{o}"} for o in obs_ids]
        res.setdefault("status", "final")

    if cmd.type == "encounter.discharged":
        res.setdefault("status", "finished")
        if body.get("unit") and not body.get("pool_id"):
            raise HTTPException(422, "body.pool_id required with body.unit")

    if cmd.type == "specimen.sent":
        body.setdefault("to_department", getattr(ctx, "org", DEFAULT).route("lab.ordered", "lab"))

    if cmd.type in ("specimen.status.updated", "imaging.status.updated") and not res.get("status"):
        raise HTTPException(422, "resource.status required")

    if cmd.type == "escrow.granted" and not body.get("holder"):
        raise HTTPException(422, "body.holder (department) required")

    status = "committed"
    if spec.safety == HOLD and spec.op == "create":
        res.setdefault("status", "requested")
        res["businessStatus"] = {"text": "held: waiting for peer agreement or a human decision"}
        status = "held"

    event_id = f"ev-{cmd.command_id}" if cmd.command_id else new_id("ev")
    return {
        "event_id": event_id,
        "type": cmd.type,
        "hlc": ctx.hlc.now(),
        "origin": {"hospital": ctx.hospital, "department": ctx.department},
        "author": {"user_id": user["user_id"], "role": role},
        "resource": res,
        "base_version": base_version,
        "body": body,
        "status": status,
    }
