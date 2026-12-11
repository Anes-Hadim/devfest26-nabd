"""Offline login: scrypt passwords, signed sessions any node of the hospital accepts."""
import time

import pytest

from nabd.shared.auth import Auth, LoginFailed, hash_password

USERS = [{"hospital": "H-A", "user_id": "H-A-nurse", "name": "N", "role": "ward_nurse", "token": "tok-x",
          "password": hash_password("correct horse")},
         {"hospital": "H-B", "user_id": "H-B-nurse", "name": "M", "role": "ward_nurse",
          "password": hash_password("correct horse")}]


def test_login_issues_a_session_every_node_accepts():
    ward, lab = Auth("H-A", USERS, "s"), Auth("H-A", USERS, "s")   # two PCs, same hospital secret
    out = ward.login("H-A-nurse", "correct horse")
    assert lab.resolve(out["token"])["role"] == "ward_nurse"      # no call to a login server
    assert "password" not in out["user"]


def test_sessions_are_bound_to_hospital_secret_and_expiry():
    a = Auth("H-A", USERS, "s")
    assert Auth("H-A", USERS, "other").resolve(a.issue("H-A-nurse")) is None     # forged / other hospital
    assert Auth("H-B", USERS, "s").resolve(a.issue("H-A-nurse")) is None
    assert a.resolve(a.issue("H-A-nurse", ttl=-1)) is None                      # expired
    tok = a.issue("H-A-nurse")
    assert a.resolve(tok[:-2] + ("A" if tok[-2] != "A" else "B") + tok[-1]) is None  # tampered


def test_wrong_passwords_lock_the_account():
    a = Auth("H-A", USERS, "s")
    for _ in range(5):
        with pytest.raises(LoginFailed):
            a.login("H-A-nurse", "guess")
    with pytest.raises(LoginFailed, match="too many"):
        a.login("H-A-nurse", "correct horse")
    with pytest.raises(LoginFailed):
        a.login("nobody", "x")


def test_demo_tokens_can_be_switched_off():
    assert Auth("H-A", USERS, "s", allow_demo=True).resolve("tok-x")["user_id"] == "H-A-nurse"
    assert Auth("H-A", USERS, "s", allow_demo=False).resolve("tok-x") is None


def test_removed_user_loses_access():
    a = Auth("H-A", USERS, "s")
    tok = a.issue("H-A-nurse")
    assert Auth("H-A", USERS[1:], "s").resolve(tok) is None
