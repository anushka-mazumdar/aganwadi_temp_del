"""
tests/test_pay_on_proof.py — Pay-on-proof supplier statements
"""

from fastapi.testclient import TestClient

from main import app
from routers import pay_on_proof

client = TestClient(app)


def test_scorecard_covers_every_bskit_supplier():
    data = client.get("/api/pay-on-proof").json()
    assert len(data["suppliers"]) == 28
    s = next(x for x in data["suppliers"] if x["supplier_id"] == "S00056")
    # 53,088 kits: 44,969 confirmed, 536 confirmed missing, 7,583 without proof
    assert (s["kits_dispatched"], s["kits_release"], s["kits_deduct"], s["kits_hold"]) == (53088, 44969, 536, 7583)
    for x in data["suppliers"]:
        assert x["kits_release"] + x["kits_deduct"] + x["kits_hold"] == x["kits_dispatched"]
    assert s["grade"] == "B"


def test_statement_amounts_only_when_rate_given():
    no_rate = client.get("/api/pay-on-proof/S00056").json()
    assert "amounts" not in no_rate["totals"]
    amounts = client.get("/api/pay-on-proof/S00056?rate=100").json()["totals"]["amounts"]
    assert amounts == {"rate_per_kit": 100.0, "invoiced": 5308800.0, "release": 4496900.0, "hold": 758300.0, "deduct": 53600.0}
    assert client.get("/api/pay-on-proof/S00056?rate=0").status_code == 422
    assert client.get("/api/pay-on-proof/UNKNOWN").status_code == 404


def test_statement_attributes_shortfall_to_driver_and_flags_data_quality():
    data = client.get("/api/pay-on-proof/S00056").json()
    first = data["lines"][0]
    assert (first["awc_id"], first["decision"], first["driver"]) == ("101032", "WITHHOLD", "Ravi")
    assert sum(d["kits_deduct"] for d in data["by_driver"]) == data["totals"]["kits_deduct"]
    assert sum(d["kits_dispatched"] for d in data["by_driver"]) == 53088
    assert any("S0001" in q for q in data["data_quality"])


def test_payment_never_exceeds_dispatched_quantity():
    lines = pay_on_proof._lines()
    over = [l for l in lines if l["over_receipt"]]
    assert len(over) == 6
    assert all(l["kits_confirmed"] <= l["kits_dispatched"] for l in lines)


def test_aww_confirmation_moves_kits_from_hold_to_release():
    lines = client.get("/api/pay-on-proof/S00056").json()["lines"]
    held = {(l["awc_id"], l["batch"]) for l in lines if l["decision"] == "HOLD"}
    pending = next(p for p in client.get("/api/receipts/pending").json()["pending"] if (p["awc_id"], p["batch"]) in held)
    before = client.get("/api/pay-on-proof/S00056").json()["totals"]
    client.post("/api/receipts/ivr", json={"awc_id": pending["awc_id"], "batch": pending["batch"], "digits": "1"})
    after = client.get("/api/pay-on-proof/S00056").json()["totals"]
    assert after["kits_hold"] == before["kits_hold"] - pending["dispatched_qty"]
    assert after["kits_release"] == before["kits_release"] + pending["dispatched_qty"]
    line = next(l for l in client.get("/api/pay-on-proof/S00056").json()["lines"]
                if l["awc_id"] == pending["awc_id"] and l["batch"] == pending["batch"])
    assert (line["decision"], line["proof"]) == ("RELEASE", "AWW phone confirmation")


def test_grade_thresholds():
    assert pay_on_proof._grade(98, 1)["grade"] == "A"
    assert pay_on_proof._grade(85, 4)["grade"] == "B"
    assert pay_on_proof._grade(70, 8)["grade"] == "C"
    assert pay_on_proof._grade(98, 20)["grade"] == "D"
