"""
routers/locations.py — AWW location check ("confirm my centre's location")
===========================================================================
About 2,200 AWCs in the department's AWC master have no GPS point (939) or a
point more than 15 km from the rest of their sector (rated "low", see
db/build.py). Wrong locations break routing and maps.

The fix is to ask the person standing at the centre. The AWW shares her
phone's location once (WhatsApp location pin or a one-tap link) while at the
AWC. Each report is checked before it is used:

    accuracy worse than 100 m             -> RETAKE (ask to try again outdoors)
    outside Andhra Pradesh                -> rejected (400)
    within 2 km of the recorded location  -> ACCEPTED (record confirmed)
    2-25 km away, inside its project area -> ACCEPTED (record corrected)
    otherwise                             -> SUPERVISOR_CHECK (stored, not applied)

Accepted locations replace the recorded coordinates in the reachability
score, hub assignment and maps. Reports are stored in data/field_reports.db,
separate from lastmile.db, so rebuilding the main database keeps them.
"""

import math
import os
import sqlite3
import threading
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, Field

from db.build import DATA_DIR
from db.engine import query

router = APIRouter()

FIELD_DB = os.path.join(DATA_DIR, "field_reports.db")
IST = timezone(timedelta(hours=5, minutes=30))
AP_BOUNDS = {"lat": (12.5, 19.5), "lon": (76.5, 85.0)}
MAX_ACCURACY_M = 100
CONFIRM_KM = 2
CORRECT_KM = 25
PROJECT_RADIUS_KM = 60
DISAGREEMENT_KM = 10
CHANNELS = {"whatsapp", "web", "ivr_sms_link"}

_lock = threading.Lock()


def _km(lat1, lon1, lat2, lon2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(a))


def _conn() -> sqlite3.Connection:
    conn = sqlite3.connect(FIELD_DB)
    conn.row_factory = sqlite3.Row
    conn.execute("""
        CREATE TABLE IF NOT EXISTS location_reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            awc_id TEXT NOT NULL,
            lat REAL NOT NULL,
            lon REAL NOT NULL,
            accuracy_m REAL,
            km_from_recorded REAL,
            status TEXT NOT NULL,
            channel TEXT NOT NULL,
            reported_at TEXT NOT NULL
        )
    """)
    return conn


def accepted_locations() -> dict:
    """Latest accepted location per AWC: {awc_id: (lat, lon)}. Used by reachability."""
    if not os.path.exists(FIELD_DB):
        return {}
    with _conn() as conn:
        rows = conn.execute(
            "SELECT awc_id, lat, lon FROM location_reports WHERE status LIKE 'ACCEPTED%' ORDER BY id"
        ).fetchall()
    return {r["awc_id"]: (r["lat"], r["lon"]) for r in rows}


def _awc(awc_id: str) -> dict:
    rows = query("""
        SELECT awc_id, awc_name, district, project, block, lat, lon, geo_confidence, geo_disagreement_km,
               COALESCE(child_6m_3_count, 0) + COALESCE(child_3y_6_count, 0) AS children
        FROM awc WHERE awc_id = ?
    """, (awc_id,))
    if not rows:
        raise HTTPException(status_code=404, detail=f"Unknown AWC {awc_id}")
    return rows[0]


def _project_centre(project: str):
    rows = query("""
        SELECT AVG(lat) AS lat, AVG(lon) AS lon FROM awc
        WHERE project = ? AND geo_confidence NOT IN ('low', 'missing') AND lat IS NOT NULL
    """, (project,))
    r = rows[0] if rows else None
    return (r["lat"], r["lon"]) if r and r["lat"] is not None else None


# No location at all, or a point far from the rest of its sector (db/build.py SECTOR_OUTLIER_KM).
NEEDS_CHECK = f"(geo_confidence IN ('low', 'missing') OR lat IS NULL OR geo_disagreement_km > {DISAGREEMENT_KM})"


def _needs_check_sql(where_extra=""):
    return f"""
        SELECT awc_id, awc_name, district, project, block, lat, lon, geo_confidence,
               ROUND(geo_disagreement_km, 1) AS layers_apart_km, ROUND(sector_offset_km, 1) AS km_from_sector,
               CASE WHEN child_6m_3_count IS NULL AND child_3y_6_count IS NULL THEN NULL
                    ELSE COALESCE(child_6m_3_count, 0) + COALESCE(child_3y_6_count, 0) END AS children
        FROM awc
        WHERE {NEEDS_CHECK} {where_extra}
    """


@router.get("/queue")
def queue(
    district: Optional[str] = Query(None),
    project: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=2000),
):
    """AWCs whose location should be checked: hardest-to-reach and most children first where known,
    otherwise farthest from the rest of their sector first."""
    from routers import reachability  # local import: reachability imports this module

    extra, params = "", []
    if district:
        extra += " AND district = ?"
        params.append(district)
    if project:
        extra += " AND project = ?"
        params.append(project)
    rows = query(_needs_check_sql(extra), tuple(params))
    done = set(accepted_locations())
    scores = reachability._scored().set_index("awc_id")["reach_score"].to_dict() if reachability.available() else {}
    pending = [r for r in rows if r["awc_id"] not in done]
    for r in pending:
        r["reach_score"] = scores.get(r["awc_id"])
        r["reason"] = ("No location on record" if r["lat"] is None
                       else "GPS layers disagree" if (r["layers_apart_km"] or 0) > DISAGREEMENT_KM
                       else f"GPS point {r['km_from_sector']:g} km from the rest of its sector" if r["km_from_sector"] is not None
                       else "Low-confidence GPS")
    pending.sort(key=lambda r: (r["reach_score"] or 0, r["children"] or 0, r["lat"] is None, r["km_from_sector"] or 0), reverse=True)
    return {"count": len(pending), "awcs": pending[:limit],
            "prompt_te": "మీ అంగన్‌వాడీ కేంద్రం వద్ద నిలబడి, మీ ఫోన్ లొకేషన్‌ను పంపండి.",
            "prompt_en": "Stand at your Anganwadi centre and send your phone's location."}


class LocationReport(BaseModel):
    awc_id: str
    lat: float
    lon: float
    accuracy_m: Optional[float] = Field(default=None, ge=0)
    channel: str = "whatsapp"


@router.post("/report")
def report_location(body: LocationReport):
    """Record a location shared by the AWW and decide whether to use it."""
    if body.channel not in CHANNELS:
        raise HTTPException(status_code=400, detail=f"channel must be one of {sorted(CHANNELS)}")
    (la0, la1), (lo0, lo1) = AP_BOUNDS["lat"], AP_BOUNDS["lon"]
    if not (la0 <= body.lat <= la1 and lo0 <= body.lon <= lo1):
        raise HTTPException(status_code=400, detail="This location is outside Andhra Pradesh. Please share the location while standing at the centre.")
    awc = _awc(body.awc_id.strip())

    if body.accuracy_m is not None and body.accuracy_m > MAX_ACCURACY_M:
        return {"status": "RETAKE", "stored": False,
                "message": f"GPS accuracy is {round(body.accuracy_m)} m. Step outside, wait a minute and try again (needs {MAX_ACCURACY_M} m or better).",
                "message_te": "జీపీఎస్ ఖచ్చితత్వం తక్కువగా ఉంది. బయటకు వచ్చి, ఒక నిమిషం ఆగి మళ్ళీ ప్రయత్నించండి."}

    km = round(_km(body.lat, body.lon, awc["lat"], awc["lon"]), 2) if awc["lat"] is not None else None
    centre = _project_centre(awc["project"])
    km_project = round(_km(body.lat, body.lon, *centre), 1) if centre else None

    if km is not None and km <= CONFIRM_KM:
        status, message = "ACCEPTED_CONFIRMED", f"Matches the recorded location ({km} km). Record confirmed."
    elif (km is None or km <= CORRECT_KM) and (km_project is None or km_project <= PROJECT_RADIUS_KM):
        status = "ACCEPTED_CORRECTED"
        message = ("First location recorded for this centre. Maps and routes now use it." if km is None
                   else f"Location corrected: {km} km from the old record. Maps and routes now use the new point.")
    else:
        status = "SUPERVISOR_CHECK"
        where = f"the recorded location ({km} km) or from " if km is not None else ""
        message = (f"Too far from {where}the {awc['project']} project area ({km_project} km). "
                   "Saved for the sector supervisor to verify; not used yet.")

    record = {
        "awc_id": awc["awc_id"], "lat": body.lat, "lon": body.lon, "accuracy_m": body.accuracy_m,
        "km_from_recorded": km, "status": status, "channel": body.channel,
        "reported_at": datetime.now(IST).isoformat(timespec="seconds"),
    }
    with _lock, _conn() as conn:
        cur = conn.execute(
            "INSERT INTO location_reports (awc_id, lat, lon, accuracy_m, km_from_recorded, status, channel, reported_at) "
            "VALUES (:awc_id, :lat, :lon, :accuracy_m, :km_from_recorded, :status, :channel, :reported_at)", record)
        record["id"] = cur.lastrowid

    if status.startswith("ACCEPTED"):
        from routers import reachability
        reachability.invalidate_cache()

    reply_te = {
        "ACCEPTED_CONFIRMED": "ధన్యవాదాలు. మీ కేంద్రం లొకేషన్ నిర్ధారించబడింది.",
        "ACCEPTED_CORRECTED": "ధన్యవాదాలు. మీ కేంద్రం లొకేషన్ సరిచేయబడింది.",
        "SUPERVISOR_CHECK": "ధన్యవాదాలు. సూపర్‌వైజర్ ఈ లొకేషన్‌ను పరిశీలిస్తారు.",
    }[status]
    return {"status": status, "stored": True, "message": message, "message_te": reply_te,
            "report": record, "recorded": {"lat": awc["lat"], "lon": awc["lon"]},
            "awc_name": awc["awc_name"], "project": awc["project"]}


@router.get("/reports")
def reports(limit: int = Query(100, ge=1, le=1000)):
    if not os.path.exists(FIELD_DB):
        return {"reports": []}
    with _conn() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM location_reports ORDER BY id DESC LIMIT ?", (limit,)).fetchall()]
    for r in rows:
        a = query("SELECT awc_name, district, project FROM awc WHERE awc_id = ?", (r["awc_id"],))
        r.update(a[0] if a else {})
    return {"reports": rows}


@router.get("/summary")
def summary():
    total = query(f"SELECT COUNT(*) AS n FROM awc WHERE {NEEDS_CHECK}")[0]["n"]
    counts = {}
    if os.path.exists(FIELD_DB):
        with _conn() as conn:
            for r in conn.execute("SELECT status, COUNT(DISTINCT awc_id) AS n FROM location_reports GROUP BY status"):
                counts[r["status"]] = r["n"]
    fixed = len(accepted_locations())
    by_district = query(f"""
        SELECT district, COUNT(*) AS awcs_to_check FROM awc
        WHERE {NEEDS_CHECK}
        GROUP BY district ORDER BY awcs_to_check DESC
    """)
    return {
        "awcs_needing_check": total,
        "fixed": fixed,
        "remaining": total - fixed,
        "confirmed": counts.get("ACCEPTED_CONFIRMED", 0),
        "corrected": counts.get("ACCEPTED_CORRECTED", 0),
        "awaiting_supervisor": counts.get("SUPERVISOR_CHECK", 0),
        "by_district": by_district,
        "rules": {"max_accuracy_m": MAX_ACCURACY_M, "confirm_within_km": CONFIRM_KM,
                  "correct_within_km": CORRECT_KM, "project_radius_km": PROJECT_RADIUS_KM},
    }
