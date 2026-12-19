"""
tests/test_reachability.py — Hard-to-reach scoring has no department data yet
"""

from fastapi.testclient import TestClient

from main import app
from routers import reachability

client = TestClient(app)


def test_endpoints_say_no_department_data_yet():
    assert not reachability.available()
    s = client.get("/api/reachability/summary").json()
    assert s["available"] is False and "No department data yet" in s["reason"] and s["by_district"] == []
    assert client.get("/api/reachability/validation").json()["available"] is False
    p = client.get("/api/reachability/plan").json()
    assert p["available"] is False and p["by_project"] == []
    a = client.get("/api/reachability/awcs?district=Alluri Sitharama Raju").json()
    assert a["available"] is False and a["awcs"] == []


def test_validation_errors():
    assert client.get("/api/reachability/plan?season=winter").status_code == 400
    assert client.get("/api/reachability/plan?months=6").status_code == 422
