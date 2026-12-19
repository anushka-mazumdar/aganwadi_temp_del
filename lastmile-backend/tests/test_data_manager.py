"""
tests/test_data_manager.py — New datasets work across every module
===================================================================
Runs against a sandbox copy of data/, never the real files. Uploads a
"next month" delivery file that differs from today's data on purpose:
a second district (Kurnool AWCs that are not in the Srikakulam sector
master), a second month, a new item and supplier, different column names,
dd-mm-yyyy dates and an Excel file. Then checks every screen's API.
"""

import io
import os
import shutil

import pandas as pd
import pytest
from fastapi.testclient import TestClient

import db.build as build_mod
import db.engine as engine
from main import app
from routers import data_manager

client = TestClient(app)

GET_ENDPOINTS = [
    "/api/dashboard/real-operations", "/api/real-data/stats", "/api/receipts/pending", "/api/receipts/summary",
    "/api/receipts/confirmations", "/api/impact/current", "/api/impact/historical", "/api/pay-on-proof",
    "/api/reachability/summary", "/api/reachability/plan", "/api/reachability/validation",
    "/api/storage-fit/summary", "/api/locations/summary", "/api/locations/queue?limit=5",
    "/api/brief/projects", "/api/data/health", "/api/public-data/cag/milk",
]


@pytest.fixture(scope="module")
def sandbox(tmp_path_factory):
    real = build_mod.DATA_DIR
    d = tmp_path_factory.mktemp("data")
    for name in os.listdir(real):
        src = os.path.join(real, name)
        if name.endswith((".db", ".db-shm", ".db-wal")) or name in ("uploads", "backups"):
            continue
        (shutil.copytree if os.path.isdir(src) else shutil.copy2)(src, os.path.join(d, name))
    mp = pytest.MonkeyPatch()
    mp.setattr(build_mod, "DATA_DIR", str(d))
    mp.setattr(engine, "DB_FILE", os.path.join(d, "lastmile.db"))
    mp.setattr(data_manager, "DATA_DIR", str(d))
    mp.setattr(data_manager, "UPLOAD_DIR", os.path.join(d, "uploads"))
    mp.setattr(data_manager, "BACKUP_DIR", os.path.join(d, "backups"))
    engine.refresh_db()
    data_manager.invalidate_all_caches()
    yield d
    mp.undo()
    engine._db_version += 1
    data_manager.invalidate_all_caches()


def _new_month_file():
    kurnool = engine.query("SELECT awc_id FROM awc WHERE district = 'Kurnool' ORDER BY awc_id LIMIT 6")
    rows = []
    for i, r in enumerate(kurnool):
        received = i % 3 != 0  # every third AWC has not confirmed
        rows.append({
            "AWC Code": r["awc_id"], "Commodity": "BALAMRUTHAM", "Supplier ID": "S09001", "Supplier": "Kurnool Foods",
            "Qty Dispatched": 20, "Dispatched On": "05-11-2025",
            "Qty Received": (20 if i % 3 == 1 else 15) if received else "", "Received On": "08-11-2025" if received else "",
        })
    rows.append({  # a Srikakulam AWC also gets a November delivery of the same item it had in Aug-Oct
        "AWC Code": "101001", "Commodity": "BS KIT", "Supplier ID": "S00056", "Supplier": "Sree Maruthi Agros",
        "Qty Dispatched": 4, "Dispatched On": "2025-11-04", "Qty Received": "", "Received On": "",
    })
    buf = io.BytesIO()
    pd.DataFrame(rows).to_excel(buf, index=False)
    return buf.getvalue(), [r["awc_id"] for r in kurnool]


def test_new_month_from_another_district_flows_through_every_module(sandbox):
    content, kurnool_ids = _new_month_file()
    pending_101001 = len([p for p in client.get("/api/receipts/pending").json()["pending"] if p["awc_id"] == "101001"])
    v = client.post("/api/data/validate/deliveries", files={"file": ("september.xlsx", content)}).json()
    assert v["missing_required_columns"] == []
    assert v["error_count"] == 0, v["errors"]
    assert v["column_mapping"]["AWC Code"] == "AWCID"
    assert v["can_commit_all"] is True
    assert v["preview"][0]["MonthYear"] == "112025"

    res = client.post(f"/api/data/commit/{v['upload_id']}", json={"mode": "append"})
    assert res.status_code == 200, res.text
    cov = res.json()["health"]["coverage"]
    assert {"Srikakulam", "Kurnool"} <= set(cov["districts"]) and len(cov["districts"]) == 26
    assert cov["months"] == ["Aug 2025", "Sep 2025", "Oct 2025", "Nov 2025"]
    assert set(cov["items"]) == {"BS Kit", "Balamrutham"}

    for path in GET_ENDPOINTS:
        assert client.get(path).status_code == 200, path

    # Kurnool AWCs get names and projects from the statewide master
    pending = client.get("/api/receipts/pending").json()["pending"]
    kur = [p for p in pending if p["awc_id"] in kurnool_ids]
    assert kur and all(p["awc_name"] and p["project"] and p["district"] == "Kurnool" for p in kur)
    # AWC 101001 gains a November pending delivery; each month is confirmed separately
    assert len([p for p in pending if p["awc_id"] == "101001"]) == pending_101001 + 1
    r1 = client.post("/api/receipts/ivr", json={"awc_id": "101001", "commodity": "BS KIT", "batch": "112025", "digits": "1"})
    assert r1.status_code == 200 and r1.json()["confirmation"]["batch"] == "112025"
    assert len([p for p in client.get("/api/receipts/pending").json()["pending"] if p["awc_id"] == "101001"]) == pending_101001

    # Short receipts at Kurnool show up as missing supplies with children affected
    missing = client.get("/api/impact/current").json()["missing"]
    assert any(m["awc_id"] in kurnool_ids and m["kits_missing"] > 0 for m in missing)

    # Both suppliers are scored; the new one has a statement
    suppliers = {s["supplier_id"] for s in client.get("/api/pay-on-proof").json()["suppliers"]}
    assert {"S00056", "S09001"} <= suppliers
    assert client.get("/api/pay-on-proof/S09001?rate=100").status_code == 200

    # Dashboard labels come from the data, not hard-coded text
    ops = client.get("/api/dashboard/real-operations").json()
    assert "26 districts" in ops["delivery_scope"]["label"] and "Balamrutham" in ops["delivery_scope"]["label"]

    # Kurnool projects now appear in the weekly brief
    project = kur[0]["project"]
    brief = client.get(f"/api/brief/{project}").json()
    assert any(a["type"] in ("RECEIPT_NOT_CONFIRMED", "MISSING_SUPPLIES") for a in brief["actions"])

    # Roll back to the previous file
    backup = res.json()["backup"]
    back = client.post("/api/data/restore", json={"dataset": "deliveries", "backup": backup})
    assert back.status_code == 200
    cov = back.json()["health"]["coverage"]
    assert cov["months"] == ["Aug 2025", "Sep 2025", "Oct 2025"] and set(cov["items"]) == {"BS Kit"}


def test_bad_file_is_rejected_with_row_level_errors(sandbox):
    bad = "awc_code,commodity,supplier_id,supplier,qty_dispatched,dispatched_on\n" \
          "101001,BS KIT,S00056,Sree Maruthi Agros,abc,2025-10-04\n" \
          "101002,BS KIT,S00056,Sree Maruthi Agros,3,not-a-date\n" \
          "101003,BS KIT,S00056,Sree Maruthi Agros,5,04-10-2025\n"
    v = client.post("/api/data/validate/deliveries", files={"file": ("oct.csv", bad.encode())}).json()
    rows = {e["row"] for e in v["errors"]}
    assert rows == {2, 3}
    assert v["valid_rows"] == 1 and v["can_commit"] is True and v["can_commit_all"] is False
    assert client.post(f"/api/data/commit/{v['upload_id']}", json={"mode": "append"}).status_code == 400
    ok = client.post(f"/api/data/commit/{v['upload_id']}", json={"mode": "append", "skip_invalid_rows": True})
    assert ok.status_code == 200
    assert "Oct 2025" in ok.json()["health"]["coverage"]["months"]


def test_missing_columns_block_the_upload(sandbox):
    v = client.post("/api/data/validate/deliveries", files={"file": ("x.csv", b"awc_code,qty\n101001,3\n")}).json()
    assert set(v["missing_required_columns"]) >= {"ItemType", "DispatchQty"}
    assert v["can_commit"] is False
    assert client.post(f"/api/data/commit/{v['upload_id']}", json={"mode": "replace"}).status_code == 404


def test_templates_and_unknown_dataset():
    t = client.get("/api/data/template/deliveries")
    assert t.status_code == 200 and t.text.startswith("AWCID,")
    assert client.get("/api/data/template/nothing").status_code == 404
