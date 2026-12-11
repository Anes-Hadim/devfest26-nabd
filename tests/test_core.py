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


def test_discharge_frees_the_bed_in_the_same_transaction(store):
    store.ingest(ev("1", "pool.defined", "ward", {"resourceType": "nabd:Pool", "id": "beds", "units": ["b1"]}))
    store.ingest(ev("2", "encounter.opened", "ward", {"resourceType": "Encounter", "id": "e1", "subject": {}}))
    store.commit_local(ev("3", "bed.assigned", "ward", {"resourceType": "nabd:Pool", "id": "beds"},
                          {"pool_id": "beds", "unit": "b1", "patient_id": "p"}))
    bad = ev("4", "encounter.discharged", "ward", {"resourceType": "Encounter", "id": "e1", "status": "finished"},
             {"pool_id": "beds", "unit": "nope"}, base="1")
    with pytest.raises(Rejected):          # unknown bed: neither the discharge nor the release happens
        store.commit_local(bad)
    assert store.get("Encounter", "e1")["version"] == 1
    store.commit_local(ev("5", "encounter.discharged", "ward", {"resourceType": "Encounter", "id": "e1",
                                                                "status": "finished"},
                          {"pool_id": "beds", "unit": "b1"}, base="1"))
    assert store.get("Encounter", "e1")["status"] == "finished"
    assert store.pools()[0]["units"]["b1"]["state"] == "free"


def test_handover_note_travels_with_the_transfer(store):
    store.ingest(ev("1", "encounter.opened", "surgery", {"resourceType": "Encounter", "id": "e1",
                                                        "subject": {"reference": "Patient/p1"}}))
    store.ingest(ev("2", "encounter.transferred", "surgery", {"resourceType": "Encounter", "id": "e1"},
                    {"to_department": "ward", "handover_note": "CABG done; watch drain; aspirin tomorrow"}, base="1"))
    assert store.get("Encounter", "e1")["owner"] == "ward"
    notes = store.search("Communication", patient="p1")
    assert len(notes) == 1 and "drain" in notes[0]["data"]


def test_worklist_follows_an_order_to_its_result(store):
    import json as _j

    from nabd.core.worklist import orders, worklist
    sr = {"resourceType": "ServiceRequest", "id": "sr1", "subject": {"reference": "Patient/p1"},
          "code": {"text": "Troponin"}, "status": "active"}
    store.ingest(ev("1", "lab.ordered", "admission", sr))
    based = {"reference": "ServiceRequest/sr1"}
    lab = worklist(store, "lab", "lab_technician")
    assert [o["next_step"] for o in lab["to_do"]] == ["specimen collected"]
    store.ingest(ev("2", "specimen.collected", "lab", {"resourceType": "Specimen", "id": "sp1", "type": {},
                                                       "subject": {"reference": "Patient/p1"}, "request": [based]}))
    store.ingest(ev("3", "lab.result.entered", "lab", {"resourceType": "Observation", "id": "o1", "code": {},
                                                       "subject": {"reference": "Patient/p1"}, "basedOn": [based]}))
    assert worklist(store, "lab", "lab_technician")["to_do"][0]["next_step"] == "result verified and released"
    store.ingest(ev("4", "lab.result.verified", "lab", {"resourceType": "DiagnosticReport", "id": "d1", "code": {},
                                                        "subject": {"reference": "Patient/p1"}, "basedOn": [based]}))
    assert worklist(store, "lab", "lab_technician")["to_do"] == []
    er = worklist(store, "admission", "er_physician", include_done=True)["my_orders"]
    assert er[0]["done"] and er[0]["progress"][2]["items"][0]["ref"] == "DiagnosticReport/d1"
    # minimum necessary: a pharmacist sees no lab orders at all
    assert orders(store, "pharmacist", "p1") == []
    assert _j.dumps(orders(store, "admission_officer", "p1")) == "[]"


def test_blood_units_cannot_be_issued_beyond_stock(store):
    store.ingest(ev("1", "pool.defined", "lab", {"resourceType": "nabd:Pool", "id": "rbc-o-neg", "kind": "count",
                                                 "quantity": 2}))
    issue = lambda eid, q: ev(eid, "blood.issued", "lab", {"resourceType": "SupplyDelivery", "id": f"s{eid}",
                                                          "patient": {"reference": "Patient/p1"}},
                              {"pool_id": "rbc-o-neg", "quantity": q})
    store.commit_local(issue("2", 2))
    with pytest.raises(Rejected):
        store.commit_local(issue("3", 1))
    with pytest.raises(Rejected):         # only the blood bank (lab) issues from its stock
        store.commit_local(ev("4", "blood.issued", "ward", {"resourceType": "SupplyDelivery", "id": "s4"},
                              {"pool_id": "rbc-o-neg", "quantity": 1}))


def test_birth_declaration_deadline_and_activity_report(store):
    from nabd.core.worklist import activity, worklist
    old = "1000000000000.0000.x"           # a birth registered long ago, never declared
    store.ingest(ev("1", "newborn.registered", "maternity",
                    {"resourceType": "Patient", "id": "nb1", "name": [{"family": "Haddad", "given": ["Amel"]}],
                     "extension": [{"url": "urn:nabd:mother", "valueReference": {"reference": "Patient/m1"}}]},
                    hlc=old))
    item = worklist(store, "admission", "admission_officer")["to_do"][0]
    assert item["next_step"] == "birth declared to the civil registrar" and item["overdue"]
    assert item["due_by"] == 1000000000 + 5 * 24 * 3600
    rep = activity(store, 0, 2e10)
    assert rep["declarations_overdue"] == 1
    assert "Haddad" not in str(rep) and "nb1" not in str(rep)   # counts only, never names or ids
    store.ingest(ev("2", "birth.declared", "admission", {"resourceType": "DocumentReference", "id": "d1",
                                                         "subject": {"reference": "Patient/nb1"}}))
    assert worklist(store, "admission", "admission_officer")["to_do"] == []
    assert activity(store, 0, 2e10)["declarations_overdue"] == 0


def test_manager_reads_no_record_and_newborn_needs_a_mother(tmp_path):
    from fastapi.testclient import TestClient

    from nabd.core.app import Ctx, create_app
    store = Store(str(tmp_path / "m.sqlite"), "maternity")
    users = {"mgr": {"hospital": "H-A", "user_id": "m", "role": "hospital_manager"},
             "mw": {"hospital": "H-A", "user_id": "w", "role": "midwife"}}
    ctx = Ctx(hospital="H-A", department="maternity", store=store, hlc=HLC("H-A/maternity"), users=users,
              peers={}, lan_token="l", admin_token="a", match_secret="s", stale_after=20)
    c = TestClient(create_app(ctx, replicate=False))
    h = lambda t: {"Authorization": f"Bearer {t}"}
    assert c.post("/commands", headers=h("mw"), json={"type": "newborn.registered",
                                                      "resource": {"name": [{"family": "X"}]}}).status_code == 422
    assert c.get("/resources/Patient", headers=h("mgr")).status_code == 403
    assert c.get("/reports/activity", headers=h("mgr")).status_code == 200
    assert c.get("/reports/activity", headers=h("mw")).status_code == 403


def test_birth_deadline_follows_law_14_08():
    import datetime as dt

    from nabd.core.worklist import birth_deadline
    day = lambda ts: dt.datetime.fromtimestamp(ts).date().isoformat()
    assert day(birth_deadline("2026-12-09", 5, [])) == "2026-12-14"   # Wed + 5 = Mon, a working day
    assert day(birth_deadline("2026-12-06", 5, [])) == "2026-12-13"   # Sun + 5 = Fri -> after the weekend, Sun
    assert day(birth_deadline("2026-06-30", 5, [])) == "2026-07-06"   # ends on 5 July (Independence Day) -> Mon
    assert day(birth_deadline("2026-12-09", 20, [])) == "2026-12-29"  # southern wilayas: 20 days
    assert day(birth_deadline("2026-12-09", 5, ["2026-12-14"])) == "2026-12-15"  # a configured religious holiday


def test_signed_refusal_blocks_the_operating_room(tmp_path):
    from fastapi.testclient import TestClient

    from nabd.core.app import Ctx, create_app
    store = Store(str(tmp_path / "s.sqlite"), "surgery")
    users = {"s": {"hospital": "H-A", "user_id": "s", "role": "surgeon"},
             "o": {"hospital": "H-A", "user_id": "o", "role": "or_coordinator"}}
    c = TestClient(create_app(Ctx(hospital="H-A", department="surgery", store=store, hlc=HLC("H-A/surgery"),
                                  users=users, peers={}, lan_token="l", admin_token="a", match_secret="m",
                                  stale_after=20), replicate=False))
    post = lambda t, type_, res, body=None: c.post("/commands", headers={"Authorization": f"Bearer {t}"},
                                                   json={"type": type_, "resource": res, "body": body or {}})
    pat = {"reference": "Patient/p1"}
    sr = post("s", "surgery.requested", {"subject": pat, "code": {"text": "CABG"}}).json()["resource"]["id"]
    based = [{"reference": f"ServiceRequest/{sr}"}]
    post("o", "pool.defined", {"id": "or", "units": ["r1"]})
    book = lambda: post("o", "surgery.scheduled", {"participant": [{"actor": pat}], "basedOn": based},
                        {"pool_id": "or", "unit": "r1", "patient_id": "p1"})
    assert post("s", "consent.refused", {"patient": pat, "sourceReference": based[0]}).status_code == 200
    r = book()
    assert r.status_code == 409 and "refused" in r.json()["detail"]
    assert post("s", "consent.recorded", {"patient": pat, "sourceReference": based[0]},
                {"emergency": True}).status_code == 422          # an emergency needs a written reason
    assert post("s", "consent.recorded", {"patient": pat, "sourceReference": based[0]},
                {"emergency": True, "reason": "unconscious, tamponade"}).status_code == 200
    assert book().status_code == 200
