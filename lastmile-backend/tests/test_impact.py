"""
tests/test_impact.py — Nutrition impact ("meals missed")
"""

from fastapi.testclient import TestClient

from main import app
from routers import impact

client = TestClient(app)


def test_current_impact_ranks_by_kits_missing_without_beneficiary_counts():
    data = client.get("/api/impact/current").json()
    assert data["beneficiaries_available"] is False and "No department data yet" in data["beneficiaries_note"]
    # Kurmanna Palem (316210) received 86 of 172 kits in Oct 2025: the largest single shortfall
    m = data["missing"][0]
    assert (m["awc_id"], m["month"], m["kits_missing"], m["kits_dispatched"]) == ("316210", "Oct 2025", 86, 172)
    assert m["children"] is None and m["children_not_covered"] is None
    s = data["summary"]
    # Rows are per AWC and month; AWC counts are distinct centres
    assert (s["awcs_unconfirmed"], s["deliveries_unconfirmed"]) == (8883, 9543)
    assert (s["awcs_with_missing_supplies"], s["deliveries_with_missing_supplies"]) == (1469, 2802)
    assert s["awcs_unconfirmed"] == len({u["awc_id"] for u in data["unconfirmed"]})
    assert s["kits_missing"] == sum(m["kits_missing"] for m in data["missing"])
    assert s["children_not_covered"] is None


def test_aww_short_report_moves_awc_from_unconfirmed_to_missing():
    awc = next(p for p in client.get("/api/receipts/pending").json()["pending"] if p["dispatched_qty"] >= 4)
    before = client.get("/api/impact/current").json()["summary"]["deliveries_unconfirmed"]
    res = client.post("/api/receipts/ivr", json={"awc_id": awc["awc_id"], "batch": awc["batch"], "digits": "2", "received_qty": awc["dispatched_qty"] // 2})
    assert "missing" in res.json()["follow_up"] and "children" not in res.json()["follow_up"]

    data = client.get("/api/impact/current").json()
    assert data["summary"]["deliveries_unconfirmed"] == before - 1
    row = next(m for m in data["missing"] if m["awc_id"] == awc["awc_id"])
    assert row["reported_by"] == "AWW phone confirmation"
    assert row["kits_missing"] == awc["dispatched_qty"] - awc["dispatched_qty"] // 2


def test_historical_needs_cag_files():
    data = client.get("/api/impact/historical").json()
    assert data["available"] is False and data["milk_by_project"] == [] and data["norms_verified"] is False


def test_norms_endpoint_flags_assumptions():
    data = client.get("/api/impact/norms").json()
    assert data["verified"] is False
    assert set(data["norms"]) == set(impact.NORMS)
