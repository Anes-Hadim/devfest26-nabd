"""Each hospital describes its own organisation; the safety rules stay the same everywhere."""
import pytest

from nabd.core.store import Store
from nabd.shared.catalog import CATALOG, READ_SCOPES
from nabd.shared.hlc import HLC
from nabd.shared.organisation import DEFAULT, Organisation, OrganisationError

SMALL_EPH = ["admission", "ward", "lab"]   # no maternity, no radiology, no pharmacy


def test_default_is_the_catalog():
    for t, spec in CATALOG.items():
        assert DEFAULT.op_roles[t] == set(spec.roles)
    assert DEFAULT.read_scopes == READ_SCOPES
    assert DEFAULT.department_of("midwife") == "maternity"


def test_small_hospital_moves_roles_grants_and_routes():
    org = Organisation(SMALL_EPH, {
        "labels": {"admission": {"fr": "Urgences médico-chirurgicales", "ar": "الاستعجالات الطبية الجراحية"}},
        "roles": {"midwife": "admission", "radiographer": "admission"},
        "grant": {"triage.recorded": ["midwife"]},
        "revoke": {"blood.requested": ["er_physician"]},
        "routing": {"imaging.requested": "admission", "medication.requested": "ward"},
    })
    assert org.department_of("midwife") == "admission"
    assert org.can_emit("midwife", "triage.recorded") and not DEFAULT.can_emit("midwife", "triage.recorded")
    assert not org.can_emit("er_physician", "blood.requested")
    assert org.can_read("midwife", CATALOG["triage.recorded"].resource)   # may read what it may now record
    assert org.route("imaging.requested", "radiology") == "admission"
    assert org.route("lab.ordered", "lab") == "lab"
    cat = org.catalog()
    assert set(cat["departments"]) == set(SMALL_EPH) and cat["labels"]["admission"]["fr"].startswith("Urgences")
    assert next(o for o in cat["operations"] if o["type"] == "lab.result.verified")["locked"]
    assert cat["fingerprint"] != DEFAULT.fingerprint


@pytest.mark.parametrize("config, says", [
    ({"grant": {"lab.result.verified": ["lab_technician"]}}, "fixed"),          # four-eyes rule
    ({"revoke": {"consent.recorded": ["surgeon"]}}, "fixed"),                    # Law 18-11
    ({"roles": {"midwife": "maternity"}}, "not a department of this hospital"),
    ({"roles": {"hospital_manager": "ward"}}, "not a department role"),
    ({"grant": {"bed.assigned": ["hospital_manager"]}}, "records nothing"),
    ({"grant": {"no.such.thing": ["midwife"]}}, "unknown operation"),
    ({"routing": {"imaging.requested": "radiology"}}, "not a department of this hospital"),
    ({"labels": {"admission": {"en": "ER"}}}, "fr"),
    ({"safety": {"bed.assigned": "APPEND"}}, "unknown section"),                 # safety classes never change
])
def test_wrong_files_are_refused_with_a_reason(config, says):
    with pytest.raises(OrganisationError, match=says):
        Organisation(SMALL_EPH, config)


def test_revoking_everyone_is_refused():
    roles = sorted(CATALOG["bed.released"].roles)
    with pytest.raises(OrganisationError, match="nobody"):
        Organisation(SMALL_EPH, {"revoke": {"bed.released": roles}})


def test_a_node_applies_its_hospitals_organisation(tmp_path):
    from fastapi.testclient import TestClient

    from nabd.core.app import Ctx, create_app

    def node(org, name):
        users = {"m": {"hospital": "H-X", "user_id": "m1", "role": "midwife", "token": "m"}}
        ctx = Ctx(hospital="H-X", department="admission", store=Store(str(tmp_path / name), "admission"),
                  hlc=HLC("H-X/admission"), users=users, peers={}, lan_token="lan", admin_token="adm",
                  match_secret="m", stale_after=20, recovering=False, org=org)
        return ctx, TestClient(create_app(ctx, replicate=False))

    reg = {"type": "patient.registered", "resource": {"id": "p1", "name": [{"family": "Bouzid", "given": ["Amel"]}],
                                                      "gender": "female", "birthDate": "1995-03-02"}}
    _, chu = node(DEFAULT, "chu.sqlite")            # a CHU: the midwife works in maternity
    r = chu.post("/commands", json=reg, headers={"Authorization": "Bearer m"})
    assert r.status_code == 403 and "works in maternity" in r.json()["detail"]
    org = Organisation(SMALL_EPH, {"roles": {"midwife": "admission"}})
    ctx, c = node(org, "eph.sqlite")                 # a small EPH: she works at admission
    assert c.post("/commands", json=reg, headers={"Authorization": "Bearer m"}).status_code == 200
    assert c.get("/status").json()["organisation"] == org.fingerprint
    assert c.get("/catalog").json()["role_departments"]["midwife"] == "admission"
    # the audit log is for the privacy officer and the manager, and a refusal is itself recorded
    assert c.get("/audit", headers={"Authorization": "Bearer m"}).status_code == 403
    assert any(row["action"] == "read:audit" and row["outcome"] == "denied" for row in ctx.store.audit_rows())
