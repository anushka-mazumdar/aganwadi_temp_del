"""
tests/test_auth.py — Worker login with a one-time code
"""

import pytest
from fastapi.testclient import TestClient

from main import app
from routers import auth

client = TestClient(app)
AWC, OTHER = "101021", "101032"


@pytest.fixture(autouse=True)
def login_required(monkeypatch):
    monkeypatch.setattr(auth, "REQUIRED", True)
    monkeypatch.setattr(auth, "OTP_MODE", "demo")


def _state_official():
    """Registering a worker phone needs an official's login."""
    with auth._conn() as conn:
        auth._upsert_official(conn, auth.Official(phone="9000099999", name="State test", role="STATE"))
    code = client.post("/api/auth/official/request-otp", json={"phone": "9000099999"}).json()["demo_code"]
    token = client.post("/api/auth/official/verify-otp", json={"phone": "9000099999", "code": code}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


def _login(awc=AWC, phone="9876543210"):
    client.put("/api/auth/workers", json={"awc_id": awc, "phone": phone, "name": "Saraswathi"}, headers=_state_official())
    code = client.post("/api/auth/request-otp", json={"awc_id": awc}).json()["demo_code"]
    return client.post("/api/auth/verify-otp", json={"awc_id": awc, "code": code}).json()["token"]


def _h(token):
    return {"Authorization": f"Bearer {token}"}


def test_worker_pages_need_login():
    assert client.get(f"/api/field/centre/{AWC}").status_code == 401
    assert client.post(f"/api/field/centre/{AWC}/usage", json={"client_id": "auth-0001", "item": "Eggs", "qty": 1}).status_code == 401
    assert client.get(f"/api/thr/beneficiaries/{AWC}").status_code == 401
    assert client.get(f"/api/growth/children/{AWC}").status_code == 401
    assert client.post("/api/receipts/ivr", json={"awc_id": AWC, "digits": "1", "channel": "app"}).status_code == 401


def test_login_gives_access_to_own_centre_only():
    token = _login()
    assert client.get(f"/api/field/centre/{AWC}", headers=_h(token)).status_code == 200
    assert client.get(f"/api/field/centre/{OTHER}", headers=_h(token)).status_code == 403
    assert client.get(f"/api/field/centre/{AWC}", headers=_h("not-a-real-token")).status_code == 401


def test_otp_rules():
    assert client.post("/api/auth/request-otp", json={"awc_id": OTHER}).status_code == 400   # no phone registered
    client.put("/api/auth/workers", json={"awc_id": AWC, "phone": "9876543210"}, headers=_state_official())
    r = client.post("/api/auth/request-otp", json={"awc_id": AWC}).json()
    assert r["sent_to"] == "******3210" and len(r["demo_code"]) == 6
    wrong = "000000" if r["demo_code"] != "000000" else "111111"
    for _ in range(auth.OTP_MAX_ATTEMPTS):
        client.post("/api/auth/verify-otp", json={"awc_id": AWC, "code": wrong})
    assert client.post("/api/auth/verify-otp", json={"awc_id": AWC, "code": r["demo_code"]}).status_code == 429
    client.post("/api/auth/request-otp", json={"awc_id": AWC})
    client.post("/api/auth/request-otp", json={"awc_id": AWC})
    assert client.post("/api/auth/request-otp", json={"awc_id": AWC}).status_code == 429   # 3 per 10 minutes


def test_code_works_once_and_new_phone_logs_out():
    client.put("/api/auth/workers", json={"awc_id": AWC, "phone": "9876543210"}, headers=_state_official())
    code = client.post("/api/auth/request-otp", json={"awc_id": AWC}).json()["demo_code"]
    token = client.post("/api/auth/verify-otp", json={"awc_id": AWC, "code": code}).json()["token"]
    assert client.post("/api/auth/verify-otp", json={"awc_id": AWC, "code": code}).status_code == 400
    client.put("/api/auth/workers", json={"awc_id": AWC, "phone": "9123456780"}, headers=_state_official())
    assert client.get(f"/api/field/centre/{AWC}", headers=_h(token)).status_code == 401


def test_logout_and_sms_mode_never_returns_the_code(monkeypatch):
    token = _login()
    client.post("/api/auth/logout", headers=_h(token))
    assert client.get(f"/api/field/centre/{AWC}", headers=_h(token)).status_code == 401
    monkeypatch.setattr(auth, "OTP_MODE", "sms")
    res = client.post("/api/auth/request-otp", json={"awc_id": AWC})
    assert res.status_code == 503 and "demo_code" not in res.text   # no SMS provider configured


def test_open_endpoints_stay_open():
    for path in ["/api/field/pilot", "/api/thr/pending", "/api/receipts/pending", f"/api/field/centre/{AWC}/monthly-report"]:
        assert client.get(path).status_code == 200, path
