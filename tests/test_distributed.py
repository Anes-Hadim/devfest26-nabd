"""Shared-index state machine and crypto, tested without Raft or HTTP."""
import itertools
import pickle

import pytest

from nabd.gateway import crypto
from nabd.gateway.state import IndexState


@pytest.fixture
def net():
    keys = {o: crypto.generate_keys() for o in ["H-A", "H-B", "H-C", "LAB-X"]}
    members = {o: {"sign_pub": k["sign_pub"], "box_pub": k["box_pub"], "voting": o != "LAB-X",
                   "scope": {"put": ["Observation"]} if o == "LAB-X" else {}} for o, k in keys.items()}
    return keys, {"network": "t", "members": members}


def entry(keys, org, kind, body, role="er_physician", eid=None, _n=itertools.count()):
    e = {"entry_id": eid or f"e{next(_n)}", "kind": kind, "org": org, "author": {"user_id": "u", "role": role},
         "ts": "t", "body": body}
    e["sig"] = crypto.sign(keys[org]["sign_priv"], IndexState.signing_bytes(e))
    return e


def put(keys, org="H-A", rid="r1", v=1, parent=None, orgs=("H-B",)):
    return entry(keys, org, "record.put", {"record_id": rid, "version": v, "parent_version": parent, "gpid": "g1",
                                           "resource_type": "Bundle", "content_hash": "h", "blob_id": "b",
                                           "share_holders": ["H-A", "H-B", "H-C"], "threshold": 2,
                                           "policy": {"orgs": list(orgs), "roles": ["er_physician"], "purposes": ["referral"]}})


def test_same_entries_same_state_everywhere(net):
    keys, g = net
    entries = [put(keys), entry(keys, "H-B", "access.request", {"request_id": "q1", "record_id": "r1", "purpose": "referral"})]
    a, b = IndexState(g), IndexState(g)
    for e in entries:
        a.apply(e); b.apply(e)
    assert a.head == b.head and a.decisions == b.decisions


def test_forged_and_replayed_entries(net):
    keys, g = net
    s = IndexState(g)
    forged = put(keys); forged["org"] = "H-B"             # claims to be H-B, signed by H-A
    assert s.apply(forged)["status"] == "rejected"
    e = put(keys, rid="r2")
    first = s.apply(e)
    again = s.apply(e)                                     # retry after reconnect
    assert again["duplicate"] and again["height"] == first["height"] and len(s.records) == 1


def test_access_policy(net):
    keys, g = net
    s = IndexState(g)
    s.apply(put(keys))
    ok = s.apply(entry(keys, "H-B", "access.request", {"request_id": "q1", "record_id": "r1", "purpose": "referral"}))
    wrong_org = s.apply(entry(keys, "H-C", "access.request", {"request_id": "q2", "record_id": "r1", "purpose": "referral"}))
    wrong_role = s.apply(entry(keys, "H-B", "access.request", {"request_id": "q3", "record_id": "r1", "purpose": "referral"},
                               role="lab_technician"))
    glass = s.apply(entry(keys, "H-C", "access.request", {"request_id": "q4", "record_id": "r1", "purpose": "emergency"}))
    assert [ok["status"], wrong_org["status"], wrong_role["status"], glass["status"]] == ["granted", "denied", "denied", "granted"]
    assert s.decisions["q4"]["break_glass"]


@pytest.mark.parametrize("chosen", [2, 3])
def test_only_owner_corrects_and_concurrent_versions_dispute(net, chosen):
    keys, g = net
    s = IndexState(g)
    s.apply(put(keys))
    assert s.apply(put(keys, org="H-B", v=2, parent=1))["status"] == "rejected"
    assert s.apply(put(keys, v=2, parent=1))["status"] == "accepted"
    assert s.apply(put(keys, v=3, parent=1))["status"] == "disputed"   # made against an old version
    assert s.records["r1"]["current"] == 2
    assert s.apply(put(keys, v=3, parent=1))["status"] == "rejected"
    assert len(s.disputes) == 1
    decision = {"record_id": "r1", "version": chosen}
    assert s.apply(entry(keys, "H-B", "record.resolve", decision))["status"] == "rejected"
    assert s.apply(entry(keys, "H-A", "record.resolve", decision))["status"] == "accepted"
    assert not s.disputes and not s.records["r1"]["candidates"]
    assert s.records["r1"]["current"] == chosen
    assert set(s.records["r1"]["versions"]) == {"1", "2", "3"}


def test_identity_conflict_is_flagged_not_merged(net):
    keys, g = net
    s = IndexState(g)
    s.apply(entry(keys, "H-C", "identity.link", {"gpid": "gC", "match_keys": ["k"]}))
    r = s.apply(entry(keys, "H-A", "identity.link", {"gpid": "gA", "match_keys": ["k"]}))
    assert r["status"] == "disputed" and s.match_index["k"] == "gC"
    s.apply(entry(keys, "H-B", "identity.merge", {"keep": "gC", "merge": "gA"}, role="admission_officer"))
    assert s.resolve_gpid("gA") == "gC" and not s.disputes


def test_learner_scope_and_enrollment(net):
    keys, g = net
    s = IndexState(g)
    assert s.apply(put(keys, org="LAB-X"))["status"] == "rejected"          # Bundle not in its scope
    new = crypto.generate_keys()
    s.apply(entry(keys, "H-A", "member.propose", {"org": "H-D", "sign_pub": new["sign_pub"], "box_pub": new["box_pub"],
                                                  "voting": True}))
    assert s.members["H-D"]["status"] == "pending"                           # 1 of 3: not yet
    s.apply(entry(keys, "H-B", "member.approve", {"org": "H-D"}))
    assert s.members["H-D"]["status"] == "active"                            # 2 of 3: majority


def test_shamir_threshold_and_sealing():
    key = bytes(range(16))
    shares = crypto.split_secret(key, 3, 2)
    for pair in itertools.combinations(shares, 2):
        assert crypto.combine_shares(list(pair)) == key
    try:                                                                     # one share reveals nothing useful
        assert crypto.combine_shares(shares[:1]) != key
    except OverflowError:
        pass
    k, other = crypto.generate_keys(), crypto.generate_keys()
    sealed = crypto.seal(k["box_pub"], b"share")                             # libsodium sealed box
    assert crypto.open_sealed(k["box_priv"], sealed) == b"share"
    with pytest.raises(Exception):
        crypto.open_sealed(other["box_priv"], sealed)                        # only the recipient opens it
    bad = dict(sealed, ct=sealed["ct"][:-4] + ("AAAA" if sealed["ct"][-4:] != "AAAA" else "BBBA"))
    with pytest.raises(Exception):
        crypto.open_sealed(k["box_priv"], bad)                               # tampering is detected
    dk, blob = crypto.encrypt_document(b"{}", b"r1|1")
    with pytest.raises(Exception):
        crypto.decrypt_document(dk, blob, b"r2|1")                           # ciphertext bound to its record


def test_secondary_participant_gate(net, tmp_path):
    """The gateway refuses learner entries before consensus: not enrolled, a hospital
    pretending to be a learner, a forged signature, or a kind outside its rights."""
    from nabd.gateway.node import Gateway, OfflineLedger
    keys, g = net
    for o, m in g["members"].items():
        m.setdefault("raft", f"127.0.0.1:{9900 + len(o)}")
    s = IndexState(g)
    gw = Gateway("H-A", g, keys["H-A"], str(tmp_path), None, {}, start_raft=False)
    gw.ledger = OfflineLedger(s)
    gw.check_learner_entry(entry(keys, "LAB-X", "access.request", {"request_id": "q", "record_id": "r1"}))
    ph = crypto.generate_keys()
    s.apply(entry(keys, "H-A", "member.propose", {"org": "PH-Y", "sign_pub": ph["sign_pub"], "box_pub": ph["box_pub"],
                                                  "voting": False}))
    keys["PH-Y"] = ph
    with pytest.raises(PermissionError, match="not enrolled"):            # proposed, not yet approved
        gw.check_learner_entry(entry(keys, "PH-Y", "access.request", {"request_id": "q", "record_id": "r1"}))
    with pytest.raises(PermissionError, match="not a secondary"):          # hospitals use the peer path
        gw.check_learner_entry(entry(keys, "H-B", "access.request", {"request_id": "q", "record_id": "r1"}))
    forged = entry(keys, "LAB-X", "access.request", {"request_id": "q", "record_id": "r1"})
    forged["body"]["record_id"] = "r2"
    with pytest.raises(PermissionError, match="bad signature"):
        gw.check_learner_entry(forged)
    with pytest.raises(PermissionError, match="may not propose"):
        gw.check_learner_entry(entry(keys, "LAB-X", "identity.merge", {"keep": "a", "merge": "b"}))


def test_learner_cannot_break_glass(net):
    keys, g = net
    s = IndexState(g)
    s.apply(put(keys))
    r = s.apply(entry(keys, "LAB-X", "access.request", {"request_id": "q1", "record_id": "r1", "purpose": "emergency"},
                      role="er_physician"))
    assert r["status"] == "denied"                                           # emergency access is for hospitals only


def test_raft_snapshot_keeps_index_state(net, tmp_path):
    """A hospital that restarts from a compacted Raft snapshot must rebuild the same index.
    (Regression: snapshots used to fail, or would have silently dropped the state.)"""
    import socket
    import time
    from nabd.gateway.ledger import IndexLedger
    keys, g = net
    with socket.socket() as sk:
        sk.bind(("127.0.0.1", 0))
        addr = f"127.0.0.1:{sk.getsockname()[1]}"
    prefix = str(tmp_path / "raft")
    led = IndexLedger(addr, [], g, prefix, compaction_entries=3)
    for i in range(8):
        led.propose(put(keys, rid=f"r{i}"))
    deadline = time.time() + 15
    while time.time() < deadline and not (tmp_path / "raft.dump").exists():
        time.sleep(0.2)
    assert (tmp_path / "raft.dump").exists(), "snapshot was never written"
    head, height = led.state.head, led.state.height
    led.destroy()
    time.sleep(0.5)
    led2 = IndexLedger(addr, [], g, prefix, compaction_entries=3)
    deadline = time.time() + 15
    while time.time() < deadline and led2.state.height < height:
        time.sleep(0.2)
    assert (led2.state.height, led2.state.head) == (height, head)
    assert len(led2.state.records) == 8
    led2.destroy()


def test_pre_review_snapshot(net):
    _, g = net
    state = IndexState(g)
    del state.reviews
    restored = pickle.loads(pickle.dumps(state))
    assert restored.reviews == {} and restored.head == state.head
    restored.reviews["example"] = {"verdict": "justified"}
    assert pickle.loads(pickle.dumps(restored)).reviews == restored.reviews


def test_break_glass_review(net):
    """Emergency reads are reviewed afterwards, only by the record owner's privacy officer, once."""
    keys, g = net
    s = IndexState(g)
    s.apply(put(keys))                                                       # H-A owns r1, shared with H-B
    s.apply(entry(keys, "H-C", "access.request", {"request_id": "q1", "record_id": "r1", "purpose": "emergency"}))
    assert s.decisions["q1"]["break_glass"]
    review = lambda org, role, v="justified": s.apply(entry(keys, org, "access.review",
                                                            {"request_id": "q1", "verdict": v}, role=role))
    assert review("H-B", "privacy_officer")["status"] == "rejected"         # not the owner
    assert review("H-A", "er_physician")["status"] == "rejected"            # not a privacy officer
    assert review("H-A", "privacy_officer", "maybe")["status"] == "rejected"
    assert review("H-A", "privacy_officer")["status"] == "accepted"
    assert review("H-A", "privacy_officer")["status"] == "rejected"         # only once
    s.apply(entry(keys, "H-B", "access.request", {"request_id": "q2", "record_id": "r1", "purpose": "referral"}))
    assert s.apply(entry(keys, "H-A", "access.review", {"request_id": "q2", "verdict": "justified"},
                         role="privacy_officer"))["status"] == "rejected"   # normal reads need no review
