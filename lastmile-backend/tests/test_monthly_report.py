"""
tests/test_monthly_report.py — One-tap monthly report
"""

from datetime import date, timedelta

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)
AWC = "101021"
TODAY = date.today()
THIS_MONTH = TODAY.replace(day=1)
LAST_MONTH_DAY = THIS_MONTH - timedelta(days=1)   # a date in the previous month


def _post(kind, cid, **body):
    return client.post(f"/api/field/centre/{AWC}/{kind}", json={"client_id": cid, **body})


def test_stock_register_balances_across_months():
    # Previous month: 100 eggs in, 30 used  -> opening 70 this month
    if (TODAY - LAST_MONTH_DAY).days <= 60:
        _post("stock-in", "rep-0001", item="Eggs", qty=100, entry_date=LAST_MONTH_DAY.isoformat())
        _post("usage", "rep-0002", item="Eggs", qty=30, entry_date=LAST_MONTH_DAY.isoformat(), beneficiaries_served=40)
        opening = 70
    else:
        opening = 0
    # This month: 50 in, 20 + 25 used on two days
    _post("stock-in", "rep-0003", item="Eggs", qty=50, entry_date=TODAY.isoformat(), source="Local supplier")
    _post("usage", "rep-0004", item="Eggs", qty=20, entry_date=TODAY.isoformat(), beneficiaries_served=45)
    if TODAY.day > 1:
        _post("usage", "rep-0005", item="Eggs", qty=25, entry_date=(TODAY - timedelta(days=1)).isoformat(), beneficiaries_served=55)
        used, days, avg, high = 45, 2, 50, 55
    else:
        used, days, avg, high = 20, 1, 45, 45

    r = client.get(f"/api/field/centre/{AWC}/monthly-report").json()
    eggs = next(s for s in r["stock"] if s["item"] == "EGGS")
    assert eggs["opening"] == opening
    assert eggs["received_other"] == 50
    assert eggs["used"] == used
    assert eggs["closing"] == opening + 50 - used
    assert eggs["feeding_days"] == days
    assert r["beneficiaries_served"]["average_per_day"] == avg
    assert r["beneficiaries_served"]["highest_day"] == high
    assert "Eggs" in r["text"]["en"] and "గుడ్లు" in r["text"]["te"]
    assert r["whatsapp_url"]["te"].startswith("https://wa.me/?text=")


def test_previous_month_report_is_separate():
    if (TODAY - LAST_MONTH_DAY).days > 60:
        return
    _post("stock-in", "rep-0101", item="Milk", qty=40, entry_date=LAST_MONTH_DAY.isoformat())
    _post("usage", "rep-0102", item="Milk", qty=15, entry_date=LAST_MONTH_DAY.isoformat())
    prev = client.get(f"/api/field/centre/{AWC}/monthly-report?month={LAST_MONTH_DAY:%Y-%m}").json()
    milk = next(s for s in prev["stock"] if s["item"] == "MILK")
    assert (milk["opening"], milk["received_other"], milk["used"], milk["closing"]) == (0, 40, 15, 25)
    assert prev["period"]["complete"] is True


def test_department_delivery_and_problems_appear_in_dispatch_month():
    client.post("/api/receipts/ivr", json={"awc_id": AWC, "digits": "2", "received_qty": 5})
    _post("issue", "rep-0201", category="SHORT_DELIVERY", item="BS KIT", note="4 kits short")
    aug = client.get(f"/api/field/centre/{AWC}/monthly-report?month=2025-08").json()
    d = aug["deliveries"][0]
    assert (d["item"], d["dispatched"], d["received"], d["status"]) == ("BS KIT", 9, 5, "SHORT_RECEIPT")
    now = client.get(f"/api/field/centre/{AWC}/monthly-report").json()
    kits = next(s for s in now["stock"] if s["item"] == "BS KIT")
    assert kits["received_department"] == 5          # confirmed by the AWW this month
    assert now["issues_open"] == 1 and now["issue_counts"] == {"Short delivery": 1}


def test_csv_and_errors():
    csv = client.get(f"/api/field/centre/{AWC}/monthly-report.csv")
    assert csv.status_code == 200 and "Opening" in csv.text
    assert client.get(f"/api/field/centre/{AWC}/monthly-report?month=2099-01").status_code == 400
    assert client.get(f"/api/field/centre/{AWC}/monthly-report?month=last").status_code == 400
    assert client.get("/api/field/centre/000000/monthly-report").status_code == 404
