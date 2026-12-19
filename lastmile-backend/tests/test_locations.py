"""
tests/test_locations.py — AWW location check
"""

from fastapi.testclient import TestClient

from main import app
from routers import locations

client = TestClient(app)


def _awc_in_queue():
    q = client.get("/api/locations/queue?district=Alluri Sitharama Raju&limit=2000").json()
    return next(a for a in q["awcs"] if a["geo_confidence"] == "low")


def test_queue_lists_unreliable_locations():
    s = client.get("/api/locations/summary").json()
    assert s["awcs_needing_check"] == 2183  # 939 with no GPS point + 1,244 over 15 km from their sector
    assert s["fixed"] == 0
    q = client.get("/api/locations/queue?limit=5").json()
    assert q["count"] == 2183
    assert q["awcs"][0]["reason"] == "No location on record"
    assert q["prompt_te"]


def test_nearby_report_is_accepted():
    awc = _awc_in_queue()
    assert "km from the rest of its sector" in awc["reason"]
    res = client.post("/api/locations/report", json={
        "awc_id": awc["awc_id"], "lat": awc["lat"] + 0.005, "lon": awc["lon"], "accuracy_m": 15})
    body = res.json()
    assert body["status"] == "ACCEPTED_CONFIRMED"
    assert abs(locations.accepted_locations()[awc["awc_id"]][0] - (awc["lat"] + 0.005)) < 1e-9
    # No longer in the queue, and the plan no longer asks to verify it
    assert awc["awc_id"] not in {a["awc_id"] for a in client.get("/api/locations/queue?district=Alluri Sitharama Raju&limit=2000").json()["awcs"]}
    assert client.get("/api/locations/summary").json()["fixed"] == 1


def test_poor_accuracy_asks_to_retake_and_is_not_stored():
    awc = _awc_in_queue()
    body = client.post("/api/locations/report", json={"awc_id": awc["awc_id"], "lat": awc["lat"], "lon": awc["lon"], "accuracy_m": 500}).json()
    assert body["status"] == "RETAKE" and body["stored"] is False
    assert client.get("/api/locations/summary").json()["fixed"] == 0


def test_far_away_report_goes_to_supervisor():
    awc = _awc_in_queue()
    body = client.post("/api/locations/report", json={"awc_id": awc["awc_id"], "lat": 14.5, "lon": 79.9, "accuracy_m": 10}).json()
    assert body["status"] == "SUPERVISOR_CHECK"
    s = client.get("/api/locations/summary").json()
    assert s["awaiting_supervisor"] == 1 and s["fixed"] == 0


def test_rejects_outside_andhra_pradesh_and_unknown_awc():
    awc = _awc_in_queue()
    assert client.post("/api/locations/report", json={"awc_id": awc["awc_id"], "lat": 28.6, "lon": 77.2}).status_code == 400
    assert client.post("/api/locations/report", json={"awc_id": "000000", "lat": 17.0, "lon": 82.0}).status_code == 404
