"""
tests/test_thr.py — Families confirm their take-home ration
"""

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)
AWC = "101021"
PHONE = "9876543210"


def _add(cid="ben-0001", phone=PHONE, consent=True, category="LACTATING", label="Lakshmi"):
    return client.post(f"/api/thr/beneficiaries/{AWC}", json={"client_id": cid, "category": category, "label": label, "phone": phone, "consent": consent})


def _give(bid, cid="thr-0001", item="Balamrutham", qty=2.5):
    return client.post(f"/api/thr/distribute/{AWC}", json={"client_id": cid, "beneficiary_id": bid, "item": item, "qty": qty})


def test_phone_needs_consent_and_is_always_masked():
    assert _add(consent=False).status_code == 400
    assert _add(phone="12345").status_code == 400
    b = _add().json()["beneficiary"]
    assert b["phone"] == "******3210"
    listed = client.get(f"/api/thr/beneficiaries/{AWC}").json()["beneficiaries"]
    assert PHONE not in str(listed) and listed[0]["phone"] == "******3210"
    # No phone at all is allowed (no confirmation call then)
    assert _add(cid="ben-0002", phone=None, consent=False, label=None).json()["beneficiary"]["can_confirm"] is False


def test_handover_counts_as_stock_used_and_asks_the_family():
    bid = _add().json()["beneficiary"]["id"]
    client.post(f"/api/field/centre/{AWC}/stock-in", json={"client_id": "thr-stock-1", "item": "Balamrutham", "qty": 20})
    res = _give(bid).json()
    assert res["family_will_be_asked"] and "బాలామృతం" in res["prompt"]["te"]
    again = _give(bid).json()  # resent from an offline phone
    assert again["duplicate"] is True
    bal = next(s for s in client.get(f"/api/field/centre/{AWC}").json()["stock"] if s["item"] == "BALAMRUTHAM")
    assert bal["used"] == 2.5 and bal["on_hand"] == 17.5
    pend = client.get(f"/api/thr/pending?awc_id={AWC}").json()["pending"]
    assert len(pend) == 1 and pend[0]["phone"] == "******3210" and PHONE not in str(pend)


def test_family_confirms_or_disputes():
    bid = _add().json()["beneficiary"]["id"]
    d1 = _give(bid, "thr-0101").json()["distribution_id"]
    d2 = _give(bid, "thr-0102", item="Eggs", qty=8).json()["distribution_id"]
    d3 = _give(bid, "thr-0103", item="Eggs", qty=8).json()["distribution_id"]
    assert client.post("/api/thr/confirm", json={"distribution_id": d1, "digits": "1"}).json()["response"] == "RECEIVED"
    assert client.post("/api/thr/confirm", json={"distribution_id": d1, "digits": "1"}).status_code == 409
    assert client.post("/api/thr/confirm", json={"distribution_id": d2, "digits": "2"}).status_code == 400
    less = client.post("/api/thr/confirm", json={"distribution_id": d2, "digits": "2", "received_qty": 5}).json()
    none = client.post("/api/thr/confirm", json={"distribution_id": d3, "digits": "3"}).json()
    assert less["issue_id"] and none["issue_id"]
    issues = client.get(f"/api/field/issues?awc_id={AWC}").json()["issues"]
    assert {i["category"] for i in issues} == {"SHORT_DELIVERY", "NOT_DELIVERED"}
    s = client.get(f"/api/thr/summary/{AWC}").json()
    assert (s["given"], s["confirmed"], s["disputed"], s["awaiting"]) == (3, 1, 2, 0)
    assert s["confirmed_pct"] == 33.3


def test_withdrawing_consent_deletes_the_phone():
    bid = _add().json()["beneficiary"]["id"]
    assert client.delete(f"/api/thr/beneficiaries/{AWC}/{bid}").json()["phone_deleted"] is True
    assert client.get(f"/api/thr/beneficiaries/{AWC}").json()["beneficiaries"] == []
    assert _give(bid, "thr-0201").status_code == 400


def test_pilot_proof_chain_and_monthly_report_include_families():
    client.put("/api/field/pilot", json={"awc_ids": [AWC]})
    bid = _add().json()["beneficiary"]["id"]
    d = _give(bid, "thr-0301").json()["distribution_id"]
    client.post("/api/thr/confirm", json={"distribution_id": d, "digits": "1"})
    c = client.get("/api/field/pilot").json()["centres"][0]
    assert c["proof_chain"]["thr_given"] == 1 and c["proof_chain"]["family_confirmed"] == 1
    r = client.get(f"/api/field/centre/{AWC}/monthly-report").json()
    assert r["thr"]["given"] == 1 and r["thr"]["confirmed"] == 1
    assert "Take-home ration" in r["text"]["en"]


def test_errors():
    assert client.post(f"/api/thr/beneficiaries/{AWC}", json={"client_id": "ben-x001", "category": "UNCLE"}).status_code == 400
    bid = _add().json()["beneficiary"]["id"]
    assert _give(bid, "thr-x002", item="BS KIT").status_code == 400
    assert client.post("/api/thr/confirm", json={"distribution_id": 999, "digits": "1"}).status_code == 404
    assert client.post(f"/api/thr/distribute/{AWC}", json={"client_id": "thr-x003", "beneficiary_id": 999, "item": "Eggs", "qty": 1}).status_code == 404
