"""
tests/test_receipts.py — AWW missed-call / IVR receipt confirmation
"""

from fastapi.testclient import TestClient

from main import app
from routers import receipts

client = TestClient(app)


def test_pending_lists_unconfirmed_dispatches_with_telugu_prompt():
    data = client.get("/api/receipts/pending").json()
    assert data["count"] == 9543
    first = data["pending"][0]
    assert first["prompt"]["te"].startswith("నమస్కారం")
    assert "Press 1" in first["prompt"]["en"]
    # Dispatched Aug 2025, so long past 7 days: escalated to the CDPO
    assert first["escalation"]["level"] == "CDPO"


def test_escalation_thresholds():
    assert receipts._escalation(10)["level"] == "NONE"
    assert receipts._escalation(72)["level"] == "SUPERVISOR"
    assert receipts._escalation(7 * 24)["level"] == "CDPO"


def test_press_1_confirms_full_delivery_and_removes_from_pending():
    awc = client.get("/api/receipts/pending").json()["pending"][0]
    before = client.get("/api/receipts/pending").json()["count"]
    res = client.post("/api/receipts/ivr", json={"awc_id": awc["awc_id"], "batch": awc["batch"], "digits": "1"})
    assert res.status_code == 200
    body = res.json()
    assert body["confirmation"]["received_qty"] == awc["dispatched_qty"]
    assert body["follow_up"] is None
    assert client.get("/api/receipts/pending").json()["count"] == before - 1
    # Cannot confirm twice
    assert client.post("/api/receipts/ivr", json={"awc_id": awc["awc_id"], "batch": awc["batch"], "digits": "1"}).status_code == 409


def test_press_2_requires_a_quantity_below_dispatched():
    awc = next(p for p in client.get("/api/receipts/pending").json()["pending"] if p["dispatched_qty"] > 1)
    assert client.post("/api/receipts/ivr", json={"awc_id": awc["awc_id"], "digits": "2"}).status_code == 400
    too_many = {"awc_id": awc["awc_id"], "digits": "2", "received_qty": awc["dispatched_qty"]}
    assert client.post("/api/receipts/ivr", json=too_many).status_code == 400
    ok = client.post("/api/receipts/ivr", json={"awc_id": awc["awc_id"], "digits": "2", "received_qty": 1})
    assert ok.status_code == 200
    assert "Supervisor" in ok.json()["follow_up"]


def test_press_3_reports_nothing_received_and_updates_dashboard():
    # An AWC with one pending delivery and no earlier shortfall, so the AWC counts move by one
    from db.engine import query
    short = {r["AWCID"] for r in query("SELECT AWCID FROM commodity_bskit WHERE delivery_status IN ('RECEIPT_ZERO_QTY', 'SHORT_RECEIPT')")}
    pending = client.get("/api/receipts/pending").json()["pending"]
    counts = {}
    for p in pending:
        counts[p["awc_id"]] = counts.get(p["awc_id"], 0) + 1
    awc = next(p for p in pending if counts[p["awc_id"]] == 1 and p["awc_id"] not in short)
    before = client.get("/api/dashboard/real-operations").json()
    res = client.post("/api/receipts/ivr", json={"awc_id": awc["awc_id"], "batch": awc["batch"], "digits": "3"})
    assert "CDPO" in res.json()["follow_up"]

    after = client.get("/api/dashboard/real-operations").json()
    assert after["kpis"]["bskit_awcs_unconfirmed"] == before["kpis"]["bskit_awcs_unconfirmed"] - 1
    assert after["kpis"]["bskit_awcs_with_anomaly"] == before["kpis"]["bskit_awcs_with_anomaly"] + 1
    assert any(awc["awc_id"] in a["message"] and a["source"] == "AWW phone confirmation" for a in after["alerts"])

    summary = client.get("/api/receipts/summary").json()
    assert summary["not_received"] == 1
    assert summary["items_missing_reported"] == awc["dispatched_qty"]


def test_invalid_key_and_unknown_awc():
    assert client.post("/api/receipts/ivr", json={"awc_id": "101002", "digits": "5"}).status_code == 400
    assert client.post("/api/receipts/ivr", json={"awc_id": "999999", "digits": "1"}).status_code == 404
