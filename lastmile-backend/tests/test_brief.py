"""
tests/test_brief.py — Weekly CDPO action brief
"""

from fastapi.testclient import TestClient

from main import app

client = TestClient(app)


def test_projects_list_puts_pilot_project_with_missing_supplies_first():
    projects = client.get("/api/brief/projects").json()["projects"]
    assert len(projects) == 257
    # Each AWC counted once: missing supplies never exceed the project's AWCs
    assert all(p["missing_supplies"] <= p["awcs"] for p in projects)
    assert projects[0]["missing_supplies"] == max(p["missing_supplies"] for p in projects)


def test_pilot_brief_ranks_missing_supplies_first_and_lists_payments():
    b = client.get("/api/brief/AMADALAVALASA?as_of=2026-11-06").json()
    assert b["actions"][0]["type"] == "MISSING_SUPPLIES"
    missing = [a for a in b["actions"] if a["type"] == "MISSING_SUPPLIES"]
    named = [a["awc_id"] for a in missing if a["awc_id"]]
    assert len(named) == 5 and len(set(named)) == 5  # five AWCs named, one each
    assert missing[-1]["awc_id"] is None and "more AWCs" in missing[-1]["en"]
    assert b["actions"][len(missing)]["type"] == "RECEIPT_NOT_CONFIRMED"
    assert b["payments"] == [{"supplier": "Sree Maruthi Agros", "hold": 554, "deduct": 88}]
    assert b["text"]["te"].count("\n") > 5 and "అంగన్‌వాడీ" in b["text"]["te"]
    assert b["whatsapp_url"]["en"].startswith("https://wa.me/?text=")
    assert b["telugu_reviewed"] is False


def test_no_monsoon_item_without_hard_to_reach_data():
    b = client.get("/api/brief/PADERU?as_of=2026-04-01").json()
    assert not any(a["type"] == "PRE_POSITION" for a in b["actions"])
    p = client.get("/api/brief/projects").json()["projects"][0]
    assert p["hard_to_reach"] is None and p["no_electricity"] is None


def test_aww_confirmation_removes_pending_item():
    before = client.get("/api/brief/BURJA?as_of=2026-11-06").json()
    pending = next(a for a in before["actions"] if a["type"] == "RECEIPT_NOT_CONFIRMED")
    awc = pending["awc_ids"][0]
    for p in client.get("/api/receipts/pending").json()["pending"]:
        if p["awc_id"] == awc:
            client.post("/api/receipts/ivr", json={"awc_id": awc, "batch": p["batch"], "digits": "1"})
    after = client.get("/api/brief/BURJA?as_of=2026-11-06").json()
    still = [a for a in after["actions"] if a["type"] == "RECEIPT_NOT_CONFIRMED"]
    assert not still or awc not in still[0]["awc_ids"]


def test_errors():
    assert client.get("/api/brief/NOPE").status_code == 404
    assert client.get("/api/brief/PADERU?as_of=yesterday").status_code == 400
