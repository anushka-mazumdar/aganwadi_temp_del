"""
tests/test_supply_chain.py — Tracking, status, delay prediction, stock, alerts and role scope
all come from the movement file, and change when the file changes.
"""

import io
import random
from datetime import datetime, timedelta

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from db.engine import query
from main import app
from routers import auth, supply_chain as sc

client = TestClient(app)
AS_OF = datetime(2026, 11, 5, 9, 0)
COLS = ["MovementID", "Commodity", "SourceType", "SourceID", "SourceName", "FPShopID", "AWCID", "Quantity", "Unit",
        "VehicleNumber", "DispatchTime", "ExpectedDelivery", "FPReceivedTime", "AWCReceivedTime", "ReceivedQty",
        "DistributedQty", "Sector", "data_source"]


def _awcs(project, n):
    return [r["awc_id"] for r in query("SELECT awc_id FROM awc WHERE project = ? ORDER BY awc_id LIMIT ?", (project, n))]


def _row(mid, awc, commodity="Rice", dispatch=None, hours=48, arrive_after=None, qty=100, received=None, distributed=None,
         vehicle="AP31T0001", sector="Test Sector A"):
    dispatch = dispatch or AS_OF - timedelta(days=3)
    expected = dispatch + timedelta(hours=hours)
    arrived = dispatch + timedelta(hours=arrive_after) if arrive_after is not None else None
    mls = commodity in ("Rice", "Dal", "P. Oil")
    return {"MovementID": mid, "Commodity": commodity, "SourceType": "MLS Point" if mls else "Stock Point",
            "SourceID": "MLS-T-01" if mls else "SP-T-01", "SourceName": "Test source", "FPShopID": "FPS-T-1" if mls else "",
            "AWCID": awc, "Quantity": qty, "Unit": "kg", "VehicleNumber": vehicle,
            "DispatchTime": dispatch.isoformat(timespec="minutes"), "ExpectedDelivery": expected.isoformat(timespec="minutes"),
            "FPReceivedTime": "", "AWCReceivedTime": arrived.isoformat(timespec="minutes") if arrived else "",
            "ReceivedQty": (received if received is not None else qty) if arrived else "",
            "DistributedQty": distributed if distributed is not None else "", "Sector": sector, "data_source": "test"}


@pytest.fixture
def movements(tmp_path, monkeypatch):
    path = tmp_path / "supply_movements.csv"
    monkeypatch.setattr(sc, "movements_path", lambda: str(path))
    monkeypatch.setenv("LASTMILE_AS_OF", AS_OF.isoformat())
    sc.invalidate()

    def write(rows):
        pd.DataFrame(rows, columns=COLS).to_csv(path, index=False)
        sc.invalidate()
    yield write
    sc.invalidate()


def _history(awcs, n_months=3, bad_vehicle="AP31TBAD1", seed=1):
    """Monthly deliveries; one vehicle is nearly always late, the others nearly never."""
    rnd = random.Random(seed)
    rows, k = [], 0
    for m in range(n_months, 0, -1):
        for awc in awcs:
            for item in ("Rice", "Dal", "Eggs"):
                k += 1
                v = rnd.choice([bad_vehicle, "AP31TGOOD1", "AP31TGOOD2", "AP31TGOOD3"])
                late = rnd.random() < (0.9 if v == bad_vehicle else 0.05)
                d = AS_OF - timedelta(days=30 * m) + timedelta(hours=rnd.randint(0, 48))
                rows.append(_row(f"H{k:05d}", awc, item, dispatch=d, hours=48, arrive_after=48 + (30 if late else -6), vehicle=v))
    return rows


def test_status_is_worked_out_from_the_times(movements):
    a, b = _awcs("AMADALAVALASA", 2)
    movements([
        _row("M1", a, hours=48, arrive_after=40),                                     # delivered on time
        _row("M2", a, "Dal", hours=48, arrive_after=60),                              # delivered 12 h late
        _row("M3", b, hours=24),                                                      # due 2 days ago, not received
        _row("M4", b, "Eggs", dispatch=AS_OF - timedelta(hours=5), hours=24),         # still on its way
    ])
    r = client.get("/api/supply/movements", params={"limit": 10}).json()
    by = {s["shipment_id"]: s for s in r["shipments"]}
    assert by["M1"]["status"] == "Delivered" and by["M1"]["hours_late"] == 0
    assert by["M2"]["status"] == "Delivered" and by["M2"]["hours_late"] == 12
    assert by["M3"]["status"] == "Delayed" and by["M3"]["hours_late"] == 48
    assert by["M4"]["status"] == "On Time" and by["M4"]["current_stage"] == "Stock Point → AWC"
    assert by["M3"]["current_stage"] == "MLS Point → FP Shop"
    k = r["kpis"]
    assert (k["delivered"], k["delayed"], k["on_time"]) == (2, 1, 1)
    assert k["on_time_delivery_pct"] == round(1 / 3 * 100, 1)   # 1 of 3 due shipments arrived on time
    # Delayed first in the list
    assert r["shipments"][0]["shipment_id"] == "M3"


def test_new_file_changes_every_screen(movements):
    a = _awcs("PADERU", 1)[0]
    movements([_row("X1", a, hours=24)])
    assert client.get("/api/supply/overview").json()["kpis"]["delayed"] == 1
    assert client.get("/api/icds/alerts/summary").json()["delivery_delay_alerts"] == 1
    movements([_row("X1", a, hours=24, arrive_after=20), _row("X2", a, "Milk", hours=24, arrive_after=20)])
    o = client.get("/api/supply/overview").json()
    assert o["kpis"]["delayed"] == 0 and o["kpis"]["delivered"] == 2
    assert client.get("/api/icds/alerts/summary").json()["delivery_delay_alerts"] == 0
    assert client.get("/api/icds/shipments").json()["total"] == 2
    assert client.get("/api/icds/hierarchy").json()["districts"][0]["projects"][0]["name"] == "PADERU"


def test_model_learns_from_history_and_explains(movements):
    awcs = _awcs("AMADALAVALASA", 25)
    rows = _history(awcs)
    rows.append(_row("OPEN-BAD", awcs[0], dispatch=AS_OF - timedelta(hours=2), hours=48, vehicle="AP31TBAD1"))
    rows.append(_row("OPEN-GOOD", awcs[1], dispatch=AS_OF - timedelta(hours=2), hours=48, vehicle="AP31TGOOD1"))
    movements(rows)
    m = client.get("/api/supply/model").json()
    assert m["ready"] and m["metrics"]["accuracy_pct"] >= 85
    assert m["top_late_factors"][0]["value"] == "AP31TBAD1"
    bad = client.get("/api/supply/movements/OPEN-BAD").json()
    good = client.get("/api/supply/movements/OPEN-GOOD").json()
    assert bad["delay_risk"] > 0.6 > good["delay_risk"]
    assert any("AP31TBAD1" in r for r in bad["risk_reasons"])
    p = client.post("/api/supply/predict", json={"awc_id": awcs[2], "commodity": "Rice", "vehicle": "AP31TBAD1"}).json()
    assert p["delay_risk_level"] == "High" and any("different vehicle" in t for t in p["recommendations"])
    alerts = client.get("/api/icds/alerts", params={"alert_type": "PREDICTED_DELAY"}).json()["alerts"]
    assert [a["shipment_id"] for a in alerts] == ["OPEN-BAD"]


def test_too_little_history_falls_back_without_crashing(movements):
    a = _awcs("AMADALAVALASA", 1)[0]
    movements([_row("S1", a, hours=48, arrive_after=40), _row("S2", a, "Dal", dispatch=AS_OF - timedelta(hours=1))])
    m = client.get("/api/supply/model").json()
    assert m["ready"] is False and "Not enough" in m["reason"]
    assert client.get("/api/supply/overview").status_code == 200


def test_alerts_escalate_and_cover_stock_short_and_distribution(movements):
    a, b, c = _awcs("AMADALAVALASA", 3)
    movements([
        _row("D-SUP", a, dispatch=AS_OF - timedelta(hours=40), hours=30),            # 10 h late -> Supervisor
        _row("D-CDPO", b, "Dal", dispatch=AS_OF - timedelta(days=3), hours=24),       # 48 h late -> CDPO / BCA
        _row("SHORT", c, "Eggs", dispatch=AS_OF - timedelta(days=4), hours=24, arrive_after=20, qty=100, received=80),
        _row("STALL", c, "Milk", dispatch=AS_OF - timedelta(days=12), hours=24, arrive_after=20, qty=50, distributed=10),
        # Rice at c: last delivered 40 days ago, nothing on the way -> stock-out
        _row("OLD1", c, "Rice", dispatch=AS_OF - timedelta(days=70), hours=24, arrive_after=20),
        _row("OLD2", c, "Rice", dispatch=AS_OF - timedelta(days=40), hours=24, arrive_after=20),
    ])
    alerts = {x["alert_id"]: x for x in client.get("/api/icds/alerts").json()["alerts"]}
    assert alerts["ALT-DELIVERY-D-SUP"]["responsible_role"] == "Sector Supervisor"
    assert alerts["ALT-DELIVERY-D-CDPO"]["responsible_role"].startswith("CDPO")
    assert alerts["ALT-SHORT-SHORT"]["severity"] == "High"
    assert alerts["ALT-BENEFICIARY-STALL"]["alert_type"] == "BENEFICIARY_INTERRUPTION"
    so = [x for x in alerts.values() if x["alert_type"] == "STOCKOUT" and x["anganwadi_id"] == c and x["commodity"] == "Rice"]
    assert so and so[0]["severity"] == "Critical" and "nothing has been dispatched" in so[0]["problem"]
    stock = client.get("/api/supply/stock", params={"awc_id": c, "commodity": "Rice"}).json()["stock"][0]
    assert stock["stock_status"] == "Out of stock"


def test_levels_drill_down_state_to_awc(movements):
    a1, a2 = _awcs("AMADALAVALASA", 2)
    p1 = _awcs("PADERU", 1)[0]
    movements([_row("L1", a1, sector="Sec A"), _row("L2", a2, sector="Sec B", hours=24), _row("L3", p1, sector="Sec P")])
    o = client.get("/api/supply/overview").json()
    assert o["level"] == "state" and {c["name"] for c in o["children"]} == {"Srikakulam", "Alluri Sitharama Raju"}
    o = client.get("/api/supply/overview", params={"district": "Srikakulam"}).json()
    assert o["level"] == "district" and [c["name"] for c in o["children"]] == ["AMADALAVALASA"]
    o = client.get("/api/supply/overview", params={"district": "Srikakulam", "project": "AMADALAVALASA"}).json()
    names = {c["name"] for c in o["children"]}
    # The AWC sector master wins where it knows the sector; otherwise the file's sector is used.
    assert len(names) == 2
    sec = o["children"][0]["name"]
    o = client.get("/api/supply/overview", params={"district": "Srikakulam", "project": "AMADALAVALASA", "sector": sec}).json()
    assert o["level"] == "sector" and o["children"][0]["awc_id"] in (a1, a2)


# ---------------------------------------------------------------- officials and scope

def _official(role, phone, **area):
    with auth._conn() as conn:
        auth._upsert_official(conn, auth.Official(phone=phone, name=f"{role} test", role=role, **area))
    code = client.post("/api/auth/official/request-otp", json={"phone": phone}).json()["demo_code"]
    r = client.post("/api/auth/official/verify-otp", json={"phone": phone, "code": code}).json()
    return {"Authorization": f"Bearer {r['token']}"}, r["official"]


def test_official_sees_only_their_area(movements, monkeypatch):
    monkeypatch.setattr(auth, "OTP_MODE", "demo")
    a = _awcs("AMADALAVALASA", 1)[0]
    p = _awcs("PADERU", 1)[0]
    movements([_row("A1", a, hours=24), _row("P1", p, hours=24)])
    h, me = _official("BCA", "9123456780", district="Alluri Sitharama Raju", project="PADERU")
    assert me["role_label"].startswith("CDPO") and "PADERU" in me["scope_label"]
    assert client.get("/api/auth/official/me", headers=h).json()["project"] == "PADERU"
    o = client.get("/api/supply/overview", headers=h).json()
    assert o["level"] == "project" and o["kpis"]["total_shipments"] == 1
    assert [x["shipment_id"] for x in client.get("/api/icds/shipments", headers=h).json()["shipments"]] == ["P1"]
    assert {x["anganwadi_id"] for x in client.get("/api/icds/alerts", headers=h).json()["alerts"]} == {p}
    assert client.get("/api/supply/overview", headers=h, params={"project": "AMADALAVALASA"}).status_code == 403
    assert client.get("/api/supply/movements/A1", headers=h).status_code == 404
    # Without a login the open view still shows everything (LASTMILE_OFFICIAL_LOGIN=optional)
    assert client.get("/api/supply/overview").json()["kpis"]["total_shipments"] == 2


def test_official_login_can_be_required(movements, monkeypatch):
    monkeypatch.setattr(auth, "OFFICIAL_LOGIN", "required")
    movements([_row("R1", _awcs("PADERU", 1)[0])])
    assert client.get("/api/supply/overview").status_code == 401
    h, _ = _official("STATE", "9123456781")
    assert client.get("/api/supply/overview", headers=h).status_code == 200


def test_only_senior_officials_register_people(movements, monkeypatch):
    monkeypatch.setattr(auth, "REQUIRED", True)
    monkeypatch.setattr(auth, "OTP_MODE", "demo")
    a = _awcs("PADERU", 1)[0]
    movements([_row("W1", a, sector="Paderu Sector 1 (demo)")])
    body = {"awc_id": a, "phone": "9876500001", "name": "AWW"}
    assert client.put("/api/auth/workers", json=body).status_code == 401
    # The AWC's sector comes from the department AWC master
    real_sector = sc.awc_area(a)["sector"]
    sup, _ = _official("SUPERVISOR", "9123456782", district="Alluri Sitharama Raju", project="PADERU", sector=real_sector)
    other, _ = _official("SUPERVISOR", "9123456783", district="Alluri Sitharama Raju", project="PADERU", sector="Paderu Sector 9 (demo)")
    assert client.put("/api/auth/workers", json=body, headers=other).status_code == 403
    assert client.put("/api/auth/workers", json=body, headers=sup).status_code == 200
    # A supervisor cannot create a CDPO; a CDPO can create a supervisor in their project only.
    new_sup = {"phone": "9123456784", "name": "New Sup", "role": "SUPERVISOR", "district": "Alluri Sitharama Raju", "project": "PADERU", "sector": "S2"}
    assert client.put("/api/auth/officials", json={**new_sup, "role": "BCA"}, headers=sup).status_code == 403
    cdpo, _ = _official("BCA", "9123456785", district="Alluri Sitharama Raju", project="PADERU")
    assert client.put("/api/auth/officials", json=new_sup, headers=cdpo).status_code == 200
    assert client.put("/api/auth/officials", json={**new_sup, "project": "ARAKU"}, headers=cdpo).status_code == 403


def test_first_state_official_comes_from_the_environment(monkeypatch):
    with auth._conn() as conn:
        conn.execute("INSERT OR REPLACE INTO officials (phone, name, role, is_demo, updated_at) VALUES ('9000000001', 'Old demo', 'STATE', 1, 'x')")
    monkeypatch.setenv("LASTMILE_STATE_OFFICIAL_PHONE", "9123456790")
    o = auth.ensure_state_official()
    assert o["role"] == "STATE" and o["phone"] == "9123456790"
    with auth._conn() as conn:
        assert not conn.execute("SELECT 1 FROM officials WHERE is_demo = 1").fetchone()
    assert client.get("/api/auth/demo-officials").status_code == 404


# ---------------------------------------------------------------- Data Manager

def test_movement_upload_is_checked():
    a = _awcs("PADERU", 1)[0]
    csv = ("challan_no,item,awc_code,qty,dispatch_date,expected_date,received_on,received_qty\n"
           f"C1,palm oil,{a},10,05-11-2026 09:00,07-11-2026 09:00,06-11-2026 18:00,9\n"
           f"C2,Rice,{a},abc,05-11-2026,04-11-2026,,\n")
    r = client.post("/api/data/validate/movements", files={"file": ("m.csv", io.BytesIO(csv.encode()), "text/csv")}).json()
    msgs = " | ".join(e["message"] for e in r["errors"])
    assert "Quantity 'abc'" in msgs and "Expected delivery is before dispatch" in msgs
    assert r["column_mapping"]["challan_no"] == "MovementID"
    assert r["preview"][0]["Commodity"] == "P. Oil"


# ---------------------------------------------------------------- real department records

def test_department_records_run_through_the_same_engine():
    o = client.get("/api/supply/overview", params={"source": "department"}).json()
    raw = query("SELECT COUNT(*) AS n FROM commodity_bskit WHERE DispatchQty > 0")[0]["n"]
    k = o["kpis"]
    assert k["total_shipments"] == raw and k["delivered"] + k["delayed"] + k["on_time"] == raw
    assert o["data"]["source"] == "department" and not o["data"]["is_demo"] and o["data"]["assumptions"]
    unconfirmed = query("SELECT COUNT(*) AS n FROM commodity_bskit WHERE delivery_status = 'UNCONFIRMED'")[0]["n"]
    # Unconfirmed deliveries are Delayed once past the 72-hour window, otherwise still on the way
    assert k["delayed"] + k["on_time"] == unconfirmed


def test_worker_confirmation_turns_a_delayed_record_into_delivered():
    first = client.get("/api/supply/movements", params={"source": "department", "status": "Delayed", "limit": 1}).json()["shipments"][0]
    before = client.get("/api/supply/overview", params={"source": "department"}).json()["kpis"]
    batch = first["shipment_id"].rsplit("-", 1)[-1]
    r = client.post("/api/receipts/ivr", json={"awc_id": first["anganwadi_id"], "batch": batch, "digits": "1", "channel": "ivr"})
    assert r.status_code == 200, r.text
    after = client.get("/api/supply/overview", params={"source": "department"}).json()["kpis"]
    # The confirmation moves "as of" to today, so deliveries still on the way also become overdue
    assert after["delivered"] == before["delivered"] + 1
    assert after["delayed"] + after["on_time"] == before["delayed"] + before["on_time"] - 1
    s = client.get(f"/api/supply/movements/{first['shipment_id']}", params={"source": "department"}).json()
    assert s["status"] == "Delivered"


def test_unknown_source_is_refused():
    assert client.get("/api/supply/overview", params={"source": "nope"}).status_code == 400

