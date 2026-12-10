"""Hospital-core invariants, tested without any network."""
import pytest

from nabd.core.store import Missing, Rejected, Store
from nabd.shared.hlc import HLC


def ev(eid, type_, dept, resource, body=None, base=None, hlc=None):
    return {"event_id": eid, "type": type_, "hlc": hlc or f"{eid:0>13}.0000.x", "origin": {"hospital": "H-A", "department": dept},
            "author": {"user_id": f"u-{dept}", "role": "r"}, "resource": resource, "base_version": base,
            "body": body or {}, "status": "committed"}


@pytest.fixture
def store(tmp_path):
    return Store(str(tmp_path / "s.sqlite"), "ward")


def test_hlc_monotonic_and_causal():
    a, b = HLC("a"), HLC("b")
    t1 = a.now(); t2 = a.now()
    assert t2 > t1
    b.observe("9999999999999.0005.a")          # remote clock far ahead
    assert b.now() > "9999999999999.0005.a"     # never orders before what it has seen


def test_replication_is_idempotent(store):
    e = ev("1", "patient.registered", "admission", {"resourceType": "Patient", "id": "p1", "name": []})
    assert store.ingest(e) == "applied"
    assert store.ingest(e) == "duplicate"
    assert len(store.events_after(0)) == 1


def test_out_of_order_events_park_then_apply(store):
    upd = ev("2", "encounter.transferred", "admission", {"resourceType": "Encounter", "id": "e1"},
             {"to_department": "ward"}, base="1")
    assert store.ingest(upd) == "parked"
    create = ev("1", "encounter.opened", "admission", {"resourceType": "Encounter", "id": "e1", "subject": {}})
    store.ingest(create)
    assert store.retry_parked() == 1
    row = store.get("Encounter", "e1")
    assert row["owner"] == "ward" and row["version"] == 2


def test_only_owner_writes(store):
    store.ingest(ev("1", "encounter.opened", "admission", {"resourceType": "Encounter", "id": "e1", "subject": {}}))
    with pytest.raises(Rejected):   # locally, not being owner is an error
        store.commit_local(ev("2", "encounter.discharged", "ward", {"resourceType": "Encounter", "id": "e1"}, base="1"))


def test_escrow_prevents_double_booking(store):
    store.ingest(ev("1", "pool.defined", "ward", {"resourceType": "nabd:Pool", "id": "beds", "units": ["b1", "b2"]}))
    store.ingest(ev("2", "escrow.granted", "ward", {"resourceType": "nabd:Grant", "id": "g1"},
                    {"pool_id": "beds", "holder": "admission", "units": ["b2"]}))
    # ward can no longer use b2, admission can (even offline), nobody can use it twice
    with pytest.raises(Rejected):
        store.commit_local(ev("3", "bed.assigned", "ward", {"resourceType": "nabd:Pool", "id": "beds"},
                              {"pool_id": "beds", "unit": "b2", "patient_id": "p"}))
    store.commit_local(ev("4", "bed.assigned", "admission", {"resourceType": "nabd:Pool", "id": "beds"},
                          {"pool_id": "beds", "unit": "b2", "patient_id": "p"}))
    with pytest.raises(Rejected):
        store.commit_local(ev("5", "bed.assigned", "admission", {"resourceType": "nabd:Pool", "id": "beds"},
                              {"pool_id": "beds", "unit": "b2", "patient_id": "q"}))


def test_counted_stock_quota(store):
    store.ingest(ev("1", "pool.defined", "pharmacy", {"resourceType": "nabd:Pool", "id": "asp", "kind": "count", "quantity": 10}))
    store.ingest(ev("2", "escrow.granted", "pharmacy", {"resourceType": "nabd:Grant", "id": "g"},
                    {"pool_id": "asp", "holder": "ward", "quantity": 3}))
    med = {"resourceType": "MedicationAdministration", "id": "m", "subject": {}, "medicationCodeableConcept": {}}
    store.commit_local(ev("3", "medication.administered", "ward", med, {"grant_id": "g", "quantity": 3}))
    with pytest.raises(Rejected):
        store.commit_local(ev("4", "medication.administered", "ward", dict(med, id="m2"), {"grant_id": "g", "quantity": 1}))


def test_destroyed_department_is_rebuilt_from_a_neighbour(tmp_path):
    """The ward's database is lost; a fresh, empty ward copies admission's log and
    ends up with the same beds, grants, records and fingerprint as before."""
    ward, adm = Store(str(tmp_path / "w.sqlite"), "ward"), Store(str(tmp_path / "a.sqlite"), "admission")
    mine = [ev("1", "pool.defined", "ward", {"resourceType": "nabd:Pool", "id": "beds", "units": ["b1", "b2"]}),
            ev("2", "escrow.granted", "ward", {"resourceType": "nabd:Grant", "id": "g1"},
               {"pool_id": "beds", "holder": "admission", "units": ["b2"]})]
    for e in mine:
        ward.commit_local(e)
    for it in ward.events_after(0):          # admission copies the ward's events
        adm.ingest(it["event"])
    adm.commit_local(ev("3", "patient.registered", "admission", {"resourceType": "Patient", "id": "p1", "name": []}))
    adm.commit_local(ev("4", "bed.assigned", "admission", {"resourceType": "nabd:Pool", "id": "beds"},
                        {"pool_id": "beds", "unit": "b2", "patient_id": "p1"}))
    for it in adm.events_after(0):           # ward catches up
        ward.ingest(it["event"])

    reborn = Store(str(tmp_path / "w2.sqlite"), "ward")   # the PC is replaced
    assert reborn.is_empty()
    for it in adm.events_after(0):           # admission serves the ward's own events too
        reborn.ingest(it["event"])
    reborn.retry_parked()

    assert reborn.fingerprint() == ward.fingerprint() == adm.fingerprint()
    assert reborn.pools() == ward.pools() and reborn.grants() == ward.grants()
    assert reborn.get("Patient", "p1")["owner"] == "admission"
    assert reborn.pools()[0]["units"]["b2"]["state"] == "occupied"
    assert reborn.audit_rows() == []         # known limit: the audit log is local and is not rebuilt


def test_empty_department_refuses_commands_until_caught_up(tmp_path):
    from fastapi.testclient import TestClient

    from nabd.core.app import Ctx, create_app, finish_recovery

    store = Store(str(tmp_path / "w.sqlite"), "ward")
    user = {"hospital": "H-A", "user_id": "u", "role": "ward_nurse", "token": "t"}
    ctx = Ctx(hospital="H-A", department="ward", store=store, hlc=HLC("H-A/ward"), users={"t": user},
              peers={"admission": "http://unused"}, lan_token="lan", admin_token="adm", match_secret="m",
              stale_after=20, recovering=True)
    client = TestClient(create_app(ctx, replicate=False))
    cmd = {"type": "pool.defined", "resource": {"id": "beds", "units": ["b1"]}}
    r = client.post("/commands", json=cmd, headers={"Authorization": "Bearer t"})
    assert r.status_code == 503 and "admission" in r.json()["detail"]
    assert client.get("/status").json()["recovering"] is True
    finish_recovery(ctx)
    assert client.post("/commands", json=cmd, headers={"Authorization": "Bearer t"}).status_code == 200


def test_audit_chain_detects_tampering(store):
    store.audit({"user_id": "u", "role": "r"}, "read", "Patient/p1", "ok")
    store.audit({"user_id": "u", "role": "r"}, "read", "Patient/p2", "ok")
    assert store.audit_verify()["ok"]
    store.db.execute("UPDATE audit SET target='Patient/zzz' WHERE seq=1")
    assert not store.audit_verify()["ok"]
