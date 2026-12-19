"""
tests/test_field_app.py — AWW app, stock ledger and delivery handshake
"""

from datetime import date, timedelta

from fastapi.testclient import TestClient

from main import app
from routers import field_app

client = TestClient(app)
AWC = "101001"  # Akkivalasa: BS Kit dispatch unconfirmed in department records


def _today(offset=0):
    return (date.today() - timedelta(days=offset)).isoformat()


def test_pilot_list_and_overview():
    res = client.put("/api/field/pilot", json={"awc_ids": [AWC, "101032"]})
    assert res.status_code == 200
    centres = {c["awc_id"]: c for c in res.json()["centres"]}
    assert centres[AWC]["pending_deliveries"] == 1
    assert client.put("/api/field/pilot", json={"awc_ids": ["999999"]}).status_code == 404


def test_centre_view_has_pending_delivery_with_handshake_code():
    data = client.get(f"/api/field/centre/{AWC}").json()
    assert data["awc"]["awc_name"]
    p = data["pending_deliveries"][0]
    assert len(p["handshake_code"]) == 6 and p["handshake_code"].isdigit()
    assert {c["code"] for c in data["issue_categories"]} >= {"SHORT_DELIVERY", "SPOILED"}


def test_offline_entries_are_stored_once():
    body = {"client_id": "phone-abc-0001", "item": "Eggs", "qty": 300, "source": "Local supplier", "entry_date": _today(3)}
    a = client.post(f"/api/field/centre/{AWC}/stock-in", json=body).json()
    b = client.post(f"/api/field/centre/{AWC}/stock-in", json=body).json()
    assert a["saved"]["duplicate"] is False and b["saved"]["duplicate"] is True
    assert a["stock"]["received_aww"] == 300 and b["stock"]["received_aww"] == 300


def test_ledger_days_left_and_suggested_indent_from_recorded_use():
    client.post(f"/api/field/centre/{AWC}/stock-in", json={"client_id": "phone-abc-1000", "item": "Eggs", "qty": 200, "entry_date": _today(5)})
    for d in range(1, 5):  # 25 eggs a day for 4 days
        client.post(f"/api/field/centre/{AWC}/usage", json={"client_id": f"phone-abc-2{d:03d}", "item": "Eggs", "qty": 25, "entry_date": _today(d)})
    eggs = next(s for s in field_app.stock_ledger(AWC) if s["item"] == "EGGS")
    assert eggs["on_hand"] == 100 and eggs["daily_use"] == 25
    assert eggs["days_left"] == 4 and eggs["status"] == "LOW"
    assert eggs["suggested_indent"] == 25 * field_app.FEEDING_DAYS - 100


def test_using_more_than_received_warns():
    res = client.post(f"/api/field/centre/{AWC}/usage", json={"client_id": "phone-abc-3001", "item": "Milk", "qty": 5, "entry_date": _today()}).json()
    assert res["stock"]["status"] == "OUT" and res["warning"]


def test_issue_report_and_resolution():
    res = client.post(f"/api/field/centre/{AWC}/issue", json={"client_id": "phone-abc-4001", "category": "SPOILED", "item": "Eggs", "note": "12 broken"})
    issue_id = res.json()["saved"]["id"]
    assert any(i["id"] == issue_id for i in client.get("/api/field/issues").json()["issues"])
    assert client.post(f"/api/field/issues/{issue_id}/resolve", json={"resolution": "Supplier replaced 12 eggs"}).status_code == 200
    assert client.post(f"/api/field/issues/{issue_id}/resolve", json={"resolution": "again"}).status_code == 404
    assert client.post(f"/api/field/centre/{AWC}/issue", json={"client_id": "phone-abc-4002", "category": "ALIENS"}).status_code == 400


def test_handshake_closes_delivery_and_shows_as_strongest_proof():
    p = client.get(f"/api/field/centre/{AWC}").json()["pending_deliveries"][0]
    kits_before = next(s for s in field_app.stock_ledger(AWC) if s["item"] == "BS KIT")["received_department"]
    wrong = "000000" if p["handshake_code"] != "000000" else "111111"
    assert client.post("/api/field/handshake", json={"awc_id": AWC, "code": wrong, "qty_delivered": 6}).status_code == 403
    ok = client.post("/api/field/handshake", json={"awc_id": AWC, "code": p["handshake_code"], "qty_delivered": p["dispatched_qty"], "driver": "murthy"})
    assert ok.status_code == 200 and ok.json()["status"] == "DELIVERY_CLOSED"
    lines = [l for l in client.get("/api/pay-on-proof/S00056").json()["lines"] if l["awc_id"] == AWC]
    assert any(l["decision"] == "RELEASE" and l["proof"].startswith("Delivery handshake") for l in lines)
    # Confirmed kits now count as stock received
    kits = next(s for s in field_app.stock_ledger(AWC) if s["item"] == "BS KIT")
    assert kits["received_department"] == kits_before + p["dispatched_qty"]
    assert client.post("/api/field/handshake", json={"awc_id": AWC, "code": p["handshake_code"], "qty_delivered": 6}).status_code == 404


def test_rejects_future_dates():
    res = client.post(f"/api/field/centre/{AWC}/usage", json={"client_id": "phone-abc-5001", "item": "Eggs", "qty": 1, "entry_date": (date.today() + timedelta(days=2)).isoformat()})
    assert res.status_code == 400


# ---------------------------------------------------------------- expiry tracking

def _stock_in(cid, item, qty, received_offset, expiry_offset):
    body = {"client_id": cid, "item": item, "qty": qty, "entry_date": _today(received_offset)}
    if expiry_offset is not None:
        body["expiry_date"] = (date.today() + timedelta(days=expiry_offset)).isoformat()
    return client.post(f"/api/field/centre/{AWC}/stock-in", json=body)


def test_use_is_taken_from_the_earliest_expiring_batch_first():
    _stock_in("exp-0001", "Eggs", 60, 2, 3)
    _stock_in("exp-0002", "Eggs", 60, 1, 40)
    client.post(f"/api/field/centre/{AWC}/usage", json={"client_id": "exp-0003", "item": "Eggs", "qty": 50, "entry_date": _today()})
    eggs = [b for b in client.get(f"/api/field/centre/{AWC}/batches").json()["batches"] if b["item"] == "EGGS"]
    assert [b["remaining"] for b in eggs] == [10, 60]
    assert all(b["status"] == "OK" for b in eggs)


def test_expired_stock_is_flagged():
    res = _stock_in("exp-0101", "Balamrutham", 12, 10, -1)
    assert res.status_code == 200
    alert = res.json()["expiry_alerts"][0]
    assert alert["status"] == "EXPIRED" and alert["at_risk_qty"] == 12 and alert["days_to_expiry"] == -1


def test_stock_that_will_expire_before_it_is_used_is_predicted():
    # The AWC master has no beneficiary counts, so daily use comes from recorded use: 2 litres a day.
    client.post(f"/api/field/centre/{AWC}/usage", json={"client_id": "exp-0200", "item": "Milk", "qty": 2, "entry_date": _today(1)})
    res = _stock_in("exp-0201", "Milk", 10, 0, 1)
    alert = next(a for a in res.json()["expiry_alerts"] if a["item"] == "MILK")
    assert alert["status"] == "WILL_EXPIRE_UNUSED"
    assert 0 < alert["at_risk_qty"] < 10


def test_no_ration_norm_estimate_without_beneficiary_counts():
    stock = client.get(f"/api/field/centre/{AWC}").json()["stock"]
    assert all("beneficiaries" not in s["daily_use_basis"] for s in stock)


def test_batch_expiring_soon_is_marked_use_first():
    # Plenty of daily use, so it will be finished, but it expires in 2 days
    client.post(f"/api/field/centre/{AWC}/usage", json={"client_id": "exp-0301", "item": "Eggs", "qty": 100, "entry_date": _today(1)})
    _stock_in("exp-0302", "Eggs", 250, 0, 2)
    eggs = next(b for b in client.get(f"/api/field/centre/{AWC}/batches").json()["batches"] if b["item"] == "EGGS")
    assert eggs["status"] == "USE_FIRST"


def test_expiry_date_validation():
    assert _stock_in("exp-0401", "Eggs", 10, 0, -3).status_code == 400   # expired before it arrived
    assert _stock_in("exp-0402", "Rice", 10, 0, 1200).status_code == 400  # more than 3 years away


def test_pilot_overview_shows_expiry_alerts():
    client.put("/api/field/pilot", json={"awc_ids": [AWC]})
    _stock_in("exp-0501", "Dal", 5, 20, -2)
    c = client.get("/api/field/pilot").json()["centres"][0]
    assert any(a["status"] == "EXPIRED" and a["item"] == "DAL" for a in c["expiry_alerts"])


def test_days_left_excludes_expired_stock():
    client.post(f"/api/field/centre/{AWC}/usage", json={"client_id": "exp-0601", "item": "Rice", "qty": 2, "entry_date": _today(1)})
    _stock_in("exp-0602", "Rice", 10, 20, -1)   # 10 kg already expired
    _stock_in("exp-0603", "Rice", 12, 0, 300)   # 12 kg good
    rice = next(s for s in client.get(f"/api/field/centre/{AWC}").json()["stock"] if s["item"] == "RICE")
    # Yesterday's 2 kg came out of the earliest-expiring batch, leaving 8 kg expired
    assert rice["on_hand"] == 20 and rice["expired_or_at_risk"] == 8 and rice["usable_on_hand"] == 12
    assert rice["days_left"] == 6.0   # 12 kg usable / 2 kg a day, not 20 / 2
