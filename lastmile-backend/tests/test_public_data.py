"""
tests/test_public_data.py — Benchmarks (not loaded) and the dashboard on department data
=========================================================================================
The published benchmark files are not in the repository, so their endpoints say
"no data yet"; the dashboard is checked against totals worked out from the raw files.
"""

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_benchmarks_say_no_department_data_yet():
    for path, key in (("cag/milk", "projects"), ("cag/eggs", "districts"), ("cag/balamrutham", "months"),
                      ("awc-types", "districts"), ("sources", "sources")):
        r = client.get(f"/api/public-data/{path}").json()
        assert r["available"] is False and r[key] == []
    assert client.get("/api/impact/historical").json()["available"] is False


def test_real_operations_uses_only_real_sources():
    res = client.get("/api/dashboard/real-operations")
    assert res.status_code == 200
    data = res.json()
    kpis = data["kpis"]
    assert kpis["bskit_receipt_confirmed_pct"] == 92.2  # 144,414 of 156,759 dispatches
    assert kpis["bskit_awcs_unconfirmed"] == 8883  # distinct AWCs, not deliveries
    assert kpis["eggs_received_pct"] == 93.7  # Oct 2025: 52,663,607 of 56,213,615 eggs
    assert kpis["bskit_received_pct"] == 94.9  # Oct 2025: 386,318 of 407,273 kits
    assert len(data["districts"]) == 26
    assert sum(d["awcs"] for d in data["districts"]) == 55746
    anomalies = [a for a in data["alerts"] if a["type"] == "RECEIPT_ANOMALY"]
    # One summary alert, then the 15 largest shortfalls
    assert "1,469 AWCs" in anomalies[0]["message"] and len(anomalies) == 16
    assert all(a.get("source") for a in data["alerts"])
    # Nothing from the generated datasets: those use pre-2022 names like "Kadapa"
    assert "Kadapa" not in {d["district"] for d in data["districts"]}
