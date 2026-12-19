"""
tests/test_storage_fit.py — Storage fit has no department data yet (no infrastructure survey)
"""

from fastapi.testclient import TestClient

from main import app
from routers import storage_fit

client = TestClient(app)


def test_plan_rules():
    assert storage_fit._plan(no_elec=True, insecure=True) == "WEEKLY_ALL"
    assert storage_fit._plan(no_elec=True, insecure=False) == "SMALL_PERISHABLE_LOTS"
    assert storage_fit._plan(no_elec=False, insecure=True) == "SHORT_CYCLE"
    assert storage_fit._plan(no_elec=False, insecure=False) == "STANDARD"


def test_endpoints_say_no_department_data_yet():
    s = client.get("/api/storage-fit/summary").json()
    assert s["available"] is False and "No department data yet" in s["reason"] and s["by_district"] == []
    f = client.get("/api/storage-fit/funding-priority?gap=no_electricity").json()
    assert f["available"] is False and f["awcs"] == []
    a = client.get("/api/storage-fit/awcs?district=Srikakulam").json()
    assert a["available"] is False and a["awcs"] == []
    assert client.get("/api/storage-fit/funding-priority?gap=roof").status_code == 400
