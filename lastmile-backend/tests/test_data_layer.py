"""
tests/test_data_layer.py — Verification of Real AP Dataset Integration
========================================================================
Validates:
- awc has 55,746 rows (the department AWC master) and 26 districts
- 101001 is in Srikakulam with lat ≈ 18.41
- 101032 shows nothing received in all three months
- view row counts == base table row counts
- all egg rows come from the department
- /awc/geojson with no filter returns 400
- every GET route without path parameters returns 200
"""

import os
import pytest
from fastapi.testclient import TestClient

from db.engine import query, get_db
from main import app

client = TestClient(app)


def test_awc_row_count_and_districts():
    """awc has 55,746 rows and 26 districts."""
    count_res = query("SELECT COUNT(*) as cnt FROM awc")
    assert count_res[0]["cnt"] == 55746

    districts_res = query("SELECT COUNT(DISTINCT district) as d_cnt FROM awc")
    assert districts_res[0]["d_cnt"] == 26


def test_awc_101001():
    """101001 is in Srikakulam with lat ≈ 18.41."""
    rows = query("SELECT awc_id, district, lat, lon, geo_confidence FROM awc WHERE awc_id = '101001'")
    assert len(rows) == 1
    r = rows[0]
    assert r["district"] == "Srikakulam"
    assert abs(float(r["lat"]) - 18.41) < 0.05
    assert abs(float(r["lon"]) - 83.90) < 0.05


def test_awc_101032_delivery_status():
    """101032 received nothing in Aug, Sep and Oct 2025."""
    rows = query("SELECT AWCID, IndentQty, DispatchQty, ReceivedQty, delivery_status FROM commodity_bskit WHERE AWCID = '101032'")
    assert len(rows) == 3
    assert {r["delivery_status"] for r in rows} == {"RECEIPT_ZERO_QTY"}


def test_view_row_counts_equal_base_tables():
    """view row counts == base table row counts."""
    base_bskit = query("SELECT COUNT(*) as cnt FROM commodity_bskit")[0]["cnt"]
    view_bskit = query("SELECT COUNT(*) as cnt FROM vw_bskit_full")[0]["cnt"]
    assert view_bskit == base_bskit

    base_eggs = query("SELECT COUNT(*) as cnt FROM commodity_eggs")[0]["cnt"]
    view_eggs = query("SELECT COUNT(*) as cnt FROM vw_eggs_full")[0]["cnt"]
    assert view_eggs == base_eggs


def test_all_egg_rows_from_department():
    """all egg rows come from the department's egg inventory log (668,396 rows, phases 1-4)."""
    rows = query("SELECT DISTINCT data_source FROM commodity_eggs")
    assert [r["data_source"] for r in rows] == ["department"]
    assert query("SELECT COUNT(*) AS n FROM commodity_eggs")[0]["n"] == 668396
    assert {r["Phase"] for r in query("SELECT DISTINCT Phase FROM commodity_eggs")} == {1, 2, 3, 4} or \
        {str(r["Phase"]) for r in query("SELECT DISTINCT Phase FROM commodity_eggs")} == {"1", "2", "3", "4"}


def test_awc_geojson_no_filter_returns_400():
    """/awc/geojson with no filter returns 400."""
    resp = client.get("/api/real-data/awc/geojson")
    assert resp.status_code == 400
    assert "Filter by district, project, or block is required" in resp.json()["detail"]


def test_all_get_routes_without_path_parameters_return_200():
    """every GET route without path parameters returns 200."""
    for route in app.routes:
        if hasattr(route, "methods") and "GET" in route.methods:
            path = route.path
            # Skip routes with path parameters like {awc_id}
            if "{" in path:
                continue
            # /api/real-data/awc/geojson requires query param by design; test with query param here
            if path == "/api/real-data/awc/geojson":
                resp = client.get(path, params={"district": "Srikakulam"})
            else:
                resp = client.get(path)

            assert resp.status_code == 200, f"Route {path} failed with status {resp.status_code}: {resp.text}"
