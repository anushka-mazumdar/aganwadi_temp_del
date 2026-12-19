"""
tests/test_growth.py — Growth monitoring has no department data yet
"""

from fastapi.testclient import TestClient

from main import app
from routers import growth

client = TestClient(app)
AWC = "101021"


def test_classification_rules():
    # Pure rules: they do not need the reference tables.
    assert growth.classify({"whz": -3.2, "waz": -1, "haz": -1}, None, False, 20)["flags"] == ["SAM"]
    assert growth.classify({"whz": -1, "waz": -2.5, "haz": -2.2}, 120, False, 20)["flags"] == ["MAM", "UNDERWEIGHT", "STUNTED"]
    assert growth.classify({"whz": None, "waz": None, "haz": None}, None, True, 20)["flags"] == ["SAM"]  # oedema
    assert growth.classify({"whz": None, "waz": None, "haz": None}, 110, False, 4)["flags"] == []      # MUAC only from 6 months


def test_endpoints_say_no_department_data_yet():
    assert not growth.available()
    for r in (client.get(f"/api/growth/children/{AWC}"),
              client.post(f"/api/growth/children/{AWC}", json={"client_id": "kid-0001", "sex": "F", "dob": "2025-01-01"}),
              client.post(f"/api/growth/measure/{AWC}", json={"client_id": "m-0001", "child_id": 1, "weight_kg": 9.0})):
        assert r.status_code == 503 and "No department data yet" in r.json()["detail"]
    s = client.get(f"/api/growth/summary/{AWC}").json()
    assert s["available"] is False and s["children"] == 0


def test_worker_app_pilot_and_monthly_report_still_load():
    app_data = client.get(f"/api/field/centre/{AWC}").json()
    assert app_data["growth"]["available"] is False and app_data["growth"]["children"] == []
    assert app_data["awc"]["children"] is None  # no beneficiary counts in the AWC master
    client.put("/api/field/pilot", json={"awc_ids": [AWC]})
    c = client.get("/api/field/pilot").json()["centres"][0]
    assert c["growth"]["available"] is False and c["children"] is None
    r = client.get(f"/api/field/centre/{AWC}/monthly-report").json()
    assert r["growth"]["children"] == 0 and r["awc"]["pregnant_women"] is None
    assert "Beneficiaries:" not in r["text"]["en"]
