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


def test_audit_chain_detects_tampering(store):
    store.audit({"user_id": "u", "role": "r"}, "read", "Patient/p1", "ok")
    store.audit({"user_id": "u", "role": "r"}, "read", "Patient/p2", "ok")
    assert store.audit_verify()["ok"]
    store.db.execute("UPDATE audit SET target='Patient/zzz' WHERE seq=1")
    assert not store.audit_verify()["ok"]
