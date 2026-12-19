"""
tests/test_planning.py — Screens rebuilt on the department's data: supplier risk, route
planner, demand forecast, supply optimization and supply position.
"""

from fastapi.testclient import TestClient

from main import app
from routers import planning_data as pdata
from routers import supply_chain as sc

client = TestClient(app)


def test_supplier_risk_scores_every_supplier_from_dispatch_records():
    sup = client.get("/api/suppliers/supplier-risk-data").json()
    assert len(sup) == 62
    assert [s["risk_score"] for s in sup] == sorted((s["risk_score"] for s in sup), reverse=True)
    for s in sup:
        assert 0 <= s["delivery_accuracy"] <= 100 and 0 <= s["on_time_rate"] <= 100
        assert s["risk_level"] in ("Critical", "High", "Medium", "Low")
    alerts = client.get("/api/suppliers/supplier-alerts").json()
    assert {a["supplier_id"] for a in alerts} == {s["supplier_id"] for s in sup if s["risk_level"] in ("Critical", "High")}
    trends = client.get("/api/suppliers/supplier-trends").json()
    assert [t["month"] for t in trends] == ["Jul 2025", "Aug 2025", "Sep 2025", "Oct 2025"]
    detail = client.get(f"/api/suppliers/supplier-analysis/{sup[0]['supplier_id']}").json()
    assert len(detail["recent_deliveries"]) == 10 and detail["by_district"]
    assert client.get("/api/suppliers/supplier-analysis/NOPE").status_code == 404


def test_route_visits_every_located_awc_of_the_sector_and_beats_code_order():
    districts = client.get("/api/routes/districts").json()
    assert len(districts) == 26
    sector = districts[0]["sectors"][0]
    r = client.post("/api/routes/optimise", json={"sector_id": sector["sector_id"], "commodity": "Eggs"}).json()
    placed = {s["id"] for s in r["optimised_route"]} | {c["id"] for c in r["centres_without_location"]}
    assert len(placed) == sector["awcs"]
    assert r["total_distance_km"] <= r["awc_order_distance_km"]
    assert r["supplier"]["vehicle"] and r["load_month"] == "2025-10"
    assert client.post("/api/routes/optimise", json={"sector_id": "0", "commodity": "Eggs"}).status_code == 404
    assert client.post("/api/routes/optimise", json={"sector_id": sector["sector_id"], "commodity": "Rice"}).status_code == 400


def test_forecast_is_the_weighted_average_of_the_last_three_months():
    f = client.get("/api/icds/forecast", params={"district": "Srikakulam"}).json()
    assert f["level"] == "Project" and f["months"] == ["Aug 2025", "Sep 2025", "Oct 2025"] and f["next_month"] == "Nov 2025"
    row = f["rows"][0]
    aug, sep, oct_ = row["history"]
    assert abs(row["forecast"] - (0.5 * oct_ + 0.3 * sep + 0.2 * aug)) <= 1
    assert row["risk_level"] == pdata.risk_level(row["fulfilment_pct"])
    # Totals one level down add up to the summary
    summary = client.get("/api/icds/forecast/summary", params={"district": "Srikakulam"}).json()
    eggs = next(c for c in summary["commodities"] if c["commodity"] == "Eggs")
    assert eggs["last_indent"] == sum(r["last_indent"] for r in f["rows"] if r["commodity"] == "Eggs")
    assert sum(eggs["awcs_by_risk"].values()) == summary["awcs"]
    awc = client.get("/api/icds/forecast/awc/101001").json()
    assert {line["line"] for line in awc["lines"]} == {"BS Kit", "E1", "E2", "E3", "E4"}


def test_optimization_only_suggests_better_suppliers():
    plan = client.get("/api/icds/optimization/plan", params={"limit": 5000}).json()
    rows = plan["rows"]
    assert rows and len(rows) == plan["total"]
    for r in rows:
        assert r["current_fulfilment_pct"] <= 85  # under 85%, shown to one decimal
        if r["suggested_supplier_id"]:
            assert r["suggested_supplier_id"] != r["current_supplier_id"]
            assert r["suggested_fulfilment_pct"] >= r["current_fulfilment_pct"] + 10
            assert r["suggested_sectors_served"] >= 3 and r["expected_gain"] >= 0
        else:
            assert r["expected_gain"] == 0
    s = client.get("/api/icds/optimization/summary").json()
    assert s["sectors_flagged"] == plan["total"]
    assert s["with_alternative"] == sum(1 for r in rows if r["suggested_supplier_id"])


def test_supply_position_breakdown_adds_up():
    p = client.get("/api/inventory/position", params={"district": "Srikakulam", "month": "Sep 2025"}).json()
    assert p["level"] == "Project" and p["month"] == "Sep 2025"
    for commodity in ("Eggs", "BS Kit"):
        total = next(t for t in p["trend"] if t["month"] == "Sep 2025" and t["commodity"] == commodity)
        parts = [b for b in p["breakdown"] if b["commodity"] == commodity]
        assert sum(b["indent"] for b in parts) == total["indent"]
        assert sum(b["received"] for b in parts) == total["received"]
    u = client.get("/api/inventory/unconfirmed", params={"district": "Srikakulam", "limit": 5}).json()
    assert u["total"] > 0 and all(r["district"] == "Srikakulam" for r in u["rows"])


def test_worker_confirmation_reaches_the_main_supply_screens():
    """A BS-kit dispatch without a receipt in the department's file turns Delivered once the worker confirms it."""
    pending = next(p for p in client.get("/api/receipts/pending").json()["pending"] if p["commodity"] == "BS KIT")
    mid = f"BSKIT-{pending['awc_id']}-{pending['batch']}"
    before = client.get(f"/api/supply/movements/{mid}").json()
    assert before["status"] != "Delivered"
    client.post("/api/receipts/ivr", json={"awc_id": pending["awc_id"], "batch": pending["batch"], "digits": "1"})
    after = client.get(f"/api/supply/movements/{mid}").json()
    assert after["status"] == "Delivered"
    sc.invalidate()


def test_no_department_data_screens_are_empty_not_invented():
    assert client.get("/api/icds/integration/poshan/beneficiaries").json()["total"] == 0
    assert client.get("/api/icds/distribution").json() == []
    g = client.get("/api/grievances/analytics").json()
    assert g["available"] is False and g["total_grievances"] == 0
