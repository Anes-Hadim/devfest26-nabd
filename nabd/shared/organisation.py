"""How one hospital is organised: its departments, where each role works, who may do what.

Every hospital is organised differently. A CHU has a maternity and a radiology department;
a small EPH may not, and its midwives work at admission. Each hospital describes this in
the optional `organisation` block of config/<hospital>.json, read by all its PCs:

    "organisation": {
      "labels":  {"admission": {"fr": "Urgences médico-chirurgicales", "ar": "..."}},
      "roles":   {"midwife": "admission"},
      "grant":   {"bed.assigned": ["midwife"]},
      "revoke":  {"blood.requested": ["er_nurse"]},
      "routing": {"imaging.requested": "admission"}
    }

What a hospital can NOT change, because the safety of the whole system rests on it:
  * the safety class of an operation (always allowed / owner decides / reserved quota / held);
  * who performs the legal and four-eyes operations listed in LOCKED;
  * the departments themselves are the seven known kinds (a hospital runs a subset).

A wrong file stops the PC at start-up with a message saying what to fix, rather than
running with rules nobody meant. All the PCs of a hospital must read the same file:
each publishes the file's fingerprint in /status so a difference is visible at once.
"""
from __future__ import annotations

import copy

from nabd.shared.catalog import CATALOG, DEPARTMENTS, READ_SCOPES, ROLES
from nabd.shared.util import canonical, sha256_hex

# who performs these is set by law or by the two-person rule, not by each hospital
LOCKED = {
    "lab.result.verified",   # the biologist validates (four eyes: not the technician who entered it)
    "consent.recorded",      # Law 18-11, art. 343
    "consent.refused",       # Law 18-11, art. 344
    "death.certified",       # a physician certifies a death
    "blood.issued",          # transfusion safety: the blood bank issues
    "hold.resolved",         # the gateway finishes held operations
    "identity.merge.proposed",
}
GOVERNANCE = "governance"
ROUTED = {"lab.ordered", "imaging.requested", "surgery.requested", "blood.requested", "newborn.registered",
          "death.certified", "medication.requested"}
LANGS = ("fr", "ar")


class OrganisationError(ValueError):
    """The organisation block of a hospital's configuration is wrong; the message says how."""


class Organisation:
    def __init__(self, departments: list[str] | None = None, config: dict | None = None):
        config = config or {}
        unknown = set(config) - {"labels", "roles", "grant", "revoke", "routing"}
        if unknown:
            raise OrganisationError(f"organisation: unknown section(s) {sorted(unknown)}; "
                                    "allowed: labels, roles, grant, revoke, routing")
        self.departments = list(departments or DEPARTMENTS)
        for d in self.departments:
            if d not in DEPARTMENTS:
                raise OrganisationError(f"department {d!r} is not one of {sorted(DEPARTMENTS)}")
        here = set(self.departments)

        self.labels: dict[str, dict[str, str]] = {}
        for d, names in (config.get("labels") or {}).items():
            if d not in here:
                raise OrganisationError(f"labels: {d!r} is not a department of this hospital")
            if not isinstance(names, dict) or set(names) - set(LANGS) or not all(isinstance(v, str) and v.strip()
                                                                             for v in names.values()):
                raise OrganisationError(f"labels.{d}: give the name as {{\"fr\": \"...\", \"ar\": \"...\"}}")
            self.labels[d] = dict(names)

        self.role_dept = dict(ROLES)
        for role, dept in (config.get("roles") or {}).items():
            if role not in ROLES or ROLES[role] in ("*", GOVERNANCE):
                raise OrganisationError(f"roles: {role!r} is not a department role")
            if dept not in here:
                raise OrganisationError(f"roles.{role}: {dept!r} is not a department of this hospital "
                                        f"({', '.join(self.departments)})")
            self.role_dept[role] = dept

        self.op_roles = {t: set(s.roles) for t, s in CATALOG.items()}
        for key in ("grant", "revoke"):
            for op, roles in (config.get(key) or {}).items():
                if op not in CATALOG:
                    raise OrganisationError(f"{key}: unknown operation {op!r}")
                if op in LOCKED:
                    raise OrganisationError(f"{key}.{op}: who performs this is fixed (law or two-person rule)")
                if not isinstance(roles, list) or not roles:
                    raise OrganisationError(f"{key}.{op}: give a list of roles")
                for r in roles:
                    if r not in ROLES or r == "gateway":
                        raise OrganisationError(f"{key}.{op}: unknown role {r!r}")
                    if key == "grant" and self.role_dept.get(r) == GOVERNANCE:
                        raise OrganisationError(f"grant.{op}: {r} works on no department and records nothing")
                if key == "grant":
                    self.op_roles[op] |= set(roles)
                else:
                    self.op_roles[op] -= set(roles)
                if not self.op_roles[op]:
                    raise OrganisationError(f"revoke.{op}: nobody would be left to perform it")

        # a role that may record something may read what it records
        self.read_scopes = copy.deepcopy(READ_SCOPES)
        for op, roles in self.op_roles.items():
            for r in roles - set(CATALOG[op].roles):
                self.read_scopes.setdefault(r, set()).update({CATALOG[op].resource, "Patient"})

        self.routing: dict[str, str] = {}
        for op, dept in (config.get("routing") or {}).items():
            if op not in ROUTED:
                raise OrganisationError(f"routing: {op!r} is not an order or declaration; one of {sorted(ROUTED)}")
            if dept not in here:
                raise OrganisationError(f"routing.{op}: {dept!r} is not a department of this hospital")
            self.routing[op] = dept

        self.fingerprint = sha256_hex(canonical({"departments": sorted(self.departments), **config}))[:16]

    # ------------------------------------------------------------- questions
    def can_emit(self, role: str, op: str) -> bool:
        return role in self.op_roles.get(op, set())

    def can_read(self, role: str, rtype: str) -> bool:
        return rtype in self.read_scopes.get(role, set())

    def department_of(self, role: str) -> str | None:
        return self.role_dept.get(role)

    def route(self, op: str, default: str) -> str:
        return self.routing.get(op, default)

    def catalog(self) -> dict:
        """What the staff interface needs to build its menus and forms."""
        return {
            "departments": {d: DEPARTMENTS[d] for d in self.departments},
            "labels": self.labels,
            "role_departments": {r: d for r, d in self.role_dept.items() if r != "gateway"},
            "operations": [{"type": s.type, "resource": s.resource, "op": s.op, "safety": s.safety,
                            "roles": sorted(self.op_roles[s.type]), "description": s.description,
                            "locked": s.type in LOCKED} for s in CATALOG.values()],
            "read_scopes": {k: sorted(v) for k, v in self.read_scopes.items()},
            "fingerprint": self.fingerprint,
        }


DEFAULT = Organisation()
