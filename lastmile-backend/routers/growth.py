"""
routers/growth.py — Growth monitoring linked to supply
=======================================================
NOT ACTIVE: the department has not shared child growth records or the growth
reference tables, so these endpoints say "no department data yet". When the
tables are placed in data/who_growth (one JSON file per indicator and sex), the
AWW records each child's monthly weight (and height / MUAC) and each
measurement is classified:

    weight-for-age        < -3 SD severely underweight, < -2 SD underweight
    weight-for-length/
    height (or MUAC)      < -3 SD (MUAC < 115 mm) severe acute malnutrition (SAM)
                          < -2 SD (MUAC < 125 mm) moderate acute malnutrition (MAM)
    length/height-for-age < -3 SD severely stunted,     < -2 SD stunted
    oedema (both feet)    SAM

plus growth faltering: no weight gain between two measurements taken at
least 25 days apart.

Children who need attention are listed with the standard next step, and the
mother's take-home-ration record is marked as priority so supply follows
need. Next steps follow common ICDS / CMAM practice and must be checked
against the department's protocol; this is not a medical diagnosis.

Z-scores use the WHO LMS method with WHO's restricted calculation beyond
±3 SD for weight-based indicators. Age is in months (days / 30.4375) with
linear interpolation between monthly table rows.
"""

import json
import math
import os
import sqlite3
import threading
from datetime import date, datetime
from functools import lru_cache
from typing import Annotated, Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from routers import auth, field_app

router = APIRouter()

TABLE_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "who_growth")
NO_DATA = "No department data yet: child growth records and growth reference tables have not been shared."


def available() -> bool:
    return os.path.exists(os.path.join(TABLE_DIR, "wfa_boys_0_5_zscores.json"))


def _require():
    if not available():
        raise HTTPException(status_code=503, detail=NO_DATA)
DAYS_PER_MONTH = 30.4375
FALTERING_MIN_DAYS = 25
# WHO flags for biologically implausible values
IMPLAUSIBLE = {"waz": (-6, 5), "whz": (-5, 5), "haz": (-6, 6)}

STATUS_ORDER = ["SAM", "MAM", "SEVERELY_UNDERWEIGHT", "UNDERWEIGHT", "FALTERING", "SEVERELY_STUNTED", "STUNTED", "NORMAL", "NOT_MEASURED"]
STATUS_TEXT = {
    "SAM": ("Severe acute malnutrition", "తీవ్ర పోషకాహార లోపం (SAM)"),
    "MAM": ("Moderate acute malnutrition", "మధ్యస్థ పోషకాహార లోపం (MAM)"),
    "SEVERELY_UNDERWEIGHT": ("Severely underweight", "తీవ్రంగా తక్కువ బరువు"),
    "UNDERWEIGHT": ("Underweight", "తక్కువ బరువు"),
    "FALTERING": ("Not gaining weight", "బరువు పెరగడం లేదు"),
    "SEVERELY_STUNTED": ("Severely stunted", "తీవ్రంగా ఎదుగుదల లోపం"),
    "STUNTED": ("Stunted", "ఎదుగుదల లోపం"),
    "NORMAL": ("Growing normally", "సాధారణ ఎదుగుదల"),
    "NOT_MEASURED": ("Not measured yet", "ఇంకా కొలవలేదు"),
}
ACTION = {
    "SAM": ("Refer to the PHC / Nutrition Rehabilitation Centre today. Priority take-home ration.",
            "ఈ రోజే PHC / పోషకాహార పునరావాస కేంద్రానికి పంపండి. టేక్-హోమ్ రేషన్‌లో ప్రాధాన్యత."),
    "MAM": ("Counsel the family on feeding, give take-home ration on priority, re-weigh in 2 weeks.",
            "కుటుంబానికి ఆహారంపై సలహా ఇవ్వండి, టేక్-హోమ్ రేషన్ ప్రాధాన్యతతో ఇవ్వండి, 2 వారాల్లో మళ్ళీ బరువు చూడండి."),
    "SEVERELY_UNDERWEIGHT": ("Refer for a health check-up. Priority take-home ration.",
                             "ఆరోగ్య పరీక్షకు పంపండి. టేక్-హోమ్ రేషన్‌లో ప్రాధాన్యత."),
    "UNDERWEIGHT": ("Counsel the family and check the child receives take-home ration every month.",
                    "కుటుంబానికి సలహా ఇవ్వండి, ప్రతి నెలా టేక్-హోమ్ రేషన్ అందుతోందో చూడండి."),
    "FALTERING": ("Home visit: check for illness and feeding problems. Re-weigh in 2 weeks.",
                  "ఇంటికి వెళ్ళి అనారోగ్యం, ఆహార సమస్యలు చూడండి. 2 వారాల్లో మళ్ళీ బరువు చూడండి."),
    "SEVERELY_STUNTED": ("Counsel on feeding and hygiene; follow up monthly.", "ఆహారం, పరిశుభ్రతపై సలహా ఇవ్వండి; ప్రతి నెలా చూడండి."),
    "STUNTED": ("Counsel on feeding and hygiene; follow up monthly.", "ఆహారం, పరిశుభ్రతపై సలహా ఇవ్వండి; ప్రతి నెలా చూడండి."),
    "NORMAL": ("Continue monthly weighing.", "ప్రతి నెలా బరువు చూడటం కొనసాగించండి."),
    "NOT_MEASURED": ("Weigh the child this month.", "ఈ నెల బిడ్డ బరువు చూడండి."),
}
PRIORITY = {"SAM", "MAM", "SEVERELY_UNDERWEIGHT"}

_lock = threading.Lock()


# ---------------------------------------------------------------- WHO tables and z-scores

@lru_cache(maxsize=None)
def _table(name: str) -> list:
    with open(os.path.join(TABLE_DIR, name + ".json")) as f:
        return json.load(f)


def _rows_for_age(indicator: str, sex: str, months: float) -> list:
    rows = _table(f"{indicator}_{'boys' if sex == 'M' else 'girls'}_0_5_zscores")
    if indicator != "lhfa":
        return rows
    # The length/height table holds month 24 twice: lying length before, standing height after.
    second = next(i for i in range(1, len(rows)) if rows[i]["x"] == rows[i - 1]["x"])
    return rows[:second] if months < 24 else rows[second:]


def _lms(rows: list, x: float):
    if x < rows[0]["x"] or x > rows[-1]["x"]:
        return None
    for lo, hi in zip(rows, rows[1:]):
        if lo["x"] <= x <= hi["x"]:
            f = 0 if hi["x"] == lo["x"] else (x - lo["x"]) / (hi["x"] - lo["x"])
            return tuple(lo[k] + f * (hi[k] - lo[k]) for k in ("L", "M", "S"))
    r = rows[-1]
    return r["L"], r["M"], r["S"]


def _z(value: float, lms, restricted: bool) -> Optional[float]:
    if lms is None:
        return None
    L, M, S = lms
    z = math.log(value / M) / S if abs(L) < 1e-9 else ((value / M) ** L - 1) / (L * S)
    if restricted and abs(z) > 3:  # WHO restricted calculation for weight-based indicators
        sd = lambda k: M * (1 + L * S * k) ** (1 / L)
        if z > 3:
            z = 3 + (value - sd(3)) / (sd(3) - sd(2))
        else:
            z = -3 + (value - sd(-3)) / (sd(-2) - sd(-3))
    return round(z, 2)


def age_months(dob: date, on: date) -> float:
    return (on - dob).days / DAYS_PER_MONTH


def zscores(sex: str, dob: date, on: date, weight_kg: float, height_cm: Optional[float]) -> dict:
    m = age_months(dob, on)
    out = {"age_months": round(m, 1), "waz": None, "haz": None, "whz": None}
    if 0 <= m <= 60:
        out["waz"] = _z(weight_kg, _lms(_rows_for_age("wfa", sex, m), m), restricted=True)
        if height_cm:
            out["haz"] = _z(height_cm, _lms(_rows_for_age("lhfa", sex, m), m), restricted=False)
            table = "wfl" if m < 24 else "wfh"
            rows = _table(f"{table}_{'boys' if sex == 'M' else 'girls'}_{'0_2' if table == 'wfl' else '2_5'}_zscores")
            out["whz"] = _z(weight_kg, _lms(rows, height_cm), restricted=True)
    return out


def classify(z: dict, muac_mm: Optional[float], oedema: bool, age_m: float) -> dict:
    flags = []
    whz, waz, haz = z.get("whz"), z.get("waz"), z.get("haz")
    muac_ok = muac_mm is not None and 6 <= age_m < 60
    if oedema or (whz is not None and whz < -3) or (muac_ok and muac_mm < 115):
        flags.append("SAM")
    elif (whz is not None and whz < -2) or (muac_ok and muac_mm < 125):
        flags.append("MAM")
    if waz is not None and waz < -3:
        flags.append("SEVERELY_UNDERWEIGHT")
    elif waz is not None and waz < -2:
        flags.append("UNDERWEIGHT")
    if haz is not None and haz < -3:
        flags.append("SEVERELY_STUNTED")
    elif haz is not None and haz < -2:
        flags.append("STUNTED")
    return {"flags": flags}


# ---------------------------------------------------------------- storage

def _conn() -> sqlite3.Connection:
    conn = field_app._conn()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS children (
            id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT UNIQUE, awc_id TEXT NOT NULL,
            label TEXT, sex TEXT NOT NULL, dob TEXT NOT NULL, mother_beneficiary_id INTEGER,
            active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS measurements (
            id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT UNIQUE, child_id INTEGER NOT NULL,
            measured_on TEXT NOT NULL, weight_kg REAL NOT NULL, height_cm REAL, muac_mm REAL,
            oedema INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
    """)
    return conn


def _assess(child, ms: list) -> dict:
    """Latest status for a child from its measurements (oldest first)."""
    if not ms:
        return {"status": "NOT_MEASURED", "flags": [], "latest": None}
    dob, sex = date.fromisoformat(child["dob"]), child["sex"]
    latest = ms[-1]
    on = date.fromisoformat(latest["measured_on"])
    z = zscores(sex, dob, on, latest["weight_kg"], latest["height_cm"])
    flags = classify(z, latest["muac_mm"], bool(latest["oedema"]), z["age_months"])["flags"]
    # Faltering: no gain since the previous measurement taken at least 25 days earlier
    prev = next((m for m in reversed(ms[:-1]) if (on - date.fromisoformat(m["measured_on"])).days >= FALTERING_MIN_DAYS), None)
    gain = round(latest["weight_kg"] - prev["weight_kg"], 2) if prev else None
    if prev and gain <= 0:
        flags.append("FALTERING")
    status = min(flags, key=STATUS_ORDER.index) if flags else "NORMAL"
    return {"status": status, "flags": sorted(flags, key=STATUS_ORDER.index),
            "latest": {"measured_on": latest["measured_on"], "weight_kg": latest["weight_kg"], "height_cm": latest["height_cm"],
                       "muac_mm": latest["muac_mm"], "oedema": bool(latest["oedema"]), **z,
                       "weight_change_kg": gain, "since": prev["measured_on"] if prev else None}}


def _children(awc_id: str) -> list:
    with _conn() as conn:
        kids = conn.execute("SELECT * FROM children WHERE awc_id = ? AND active = 1 ORDER BY id", (awc_id,)).fetchall()
        ms = conn.execute("""SELECT m.* FROM measurements m JOIN children c ON c.id = m.child_id
                             WHERE c.awc_id = ? ORDER BY m.measured_on, m.id""", (awc_id,)).fetchall()
    by_child = {}
    for m in ms:
        by_child.setdefault(m["child_id"], []).append(dict(m))
    today = datetime.now(field_app.IST).date()
    out = []
    for k in kids:
        a = _assess(k, by_child.get(k["id"], []))
        st = a["status"]
        out.append({"id": k["id"], "label": k["label"], "sex": k["sex"], "dob": k["dob"],
                    "age_months": round(age_months(date.fromisoformat(k["dob"]), today), 1),
                    "mother_beneficiary_id": k["mother_beneficiary_id"], **a,
                    "status_en": STATUS_TEXT[st][0], "status_te": STATUS_TEXT[st][1],
                    "action_en": ACTION[st][0], "action_te": ACTION[st][1], "priority": st in PRIORITY,
                    "measurements": len(by_child.get(k["id"], []))})
    out.sort(key=lambda c: (STATUS_ORDER.index(c["status"]), -c["age_months"]))
    return out


def summary_for(awc_id: str, month_start: Optional[str] = None) -> dict:
    kids = _children(awc_id) if available() else []
    counts = {s: 0 for s in STATUS_ORDER}
    flags = {s: 0 for s in STATUS_ORDER}
    for k in kids:
        counts[k["status"]] += 1
        for f in k["flags"]:
            flags[f] += 1
    measured_this_month = None
    if month_start:
        measured_this_month = sum(1 for k in kids if k["latest"] and k["latest"]["measured_on"] >= month_start)
    return {"children": len(kids), "measured": sum(1 for k in kids if k["latest"]),
            "measured_this_month": measured_this_month, "by_status": counts, "with_flag": flags,
            "needing_attention": [k for k in kids if k["status"] not in ("NORMAL", "NOT_MEASURED")],
            "priority_mothers": sorted({k["mother_beneficiary_id"] for k in kids if k["priority"] and k["mother_beneficiary_id"]}),
            "available": available(), "reason": None if available() else NO_DATA}


# ---------------------------------------------------------------- endpoints

class NewChild(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    label: Optional[str] = Field(default=None, max_length=60)
    sex: str = Field(pattern="^[MF]$")
    dob: date
    mother_beneficiary_id: Optional[int] = None


@router.post("/children/{awc_id}")
def add_child(awc_id: str, body: NewChild, authorization: Annotated[Optional[str], Header()] = None):
    auth.require_worker(awc_id, authorization)
    _require()
    awc = field_app._awc(awc_id)
    today = datetime.now(field_app.IST).date()
    if body.dob > today or (today - body.dob).days > 6 * 366:
        raise HTTPException(status_code=400, detail="Date of birth must be within the last 6 years")
    if body.mother_beneficiary_id is not None:
        from routers import thr
        with thr._conn() as conn:
            thr._beneficiary(conn, awc["awc_id"], body.mother_beneficiary_id)
    with _lock, _conn() as conn:
        try:
            cur = conn.execute("INSERT INTO children (client_id, awc_id, label, sex, dob, mother_beneficiary_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                               (body.client_id, awc["awc_id"], (body.label or "").strip() or None, body.sex, body.dob.isoformat(),
                                body.mother_beneficiary_id, field_app._now()))
            cid, dup = cur.lastrowid, False
        except sqlite3.IntegrityError:
            cid, dup = conn.execute("SELECT id FROM children WHERE client_id = ?", (body.client_id,)).fetchone()["id"], True
    return {"child_id": cid, "duplicate": dup}


class Measurement(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    child_id: int
    measured_on: Optional[date] = None
    weight_kg: float = Field(gt=0.5, lt=40)
    height_cm: Optional[float] = Field(default=None, gt=40, lt=130)
    muac_mm: Optional[float] = Field(default=None, gt=70, lt=250)
    oedema: bool = False
    confirm_unusual: bool = False


@router.post("/measure/{awc_id}")
def measure(awc_id: str, body: Measurement, authorization: Annotated[Optional[str], Header()] = None):
    auth.require_worker(awc_id, authorization)
    _require()
    awc = field_app._awc(awc_id)
    on = date.fromisoformat(field_app._entry_date(body.measured_on))
    with _conn() as conn:
        child = conn.execute("SELECT * FROM children WHERE id = ? AND awc_id = ?", (body.child_id, awc["awc_id"])).fetchone()
    if not child:
        raise HTTPException(status_code=404, detail="Child not found at this AWC")
    dob = date.fromisoformat(child["dob"])
    if on < dob:
        raise HTTPException(status_code=400, detail="Measurement date is before the date of birth")
    z = zscores(child["sex"], dob, on, body.weight_kg, body.height_cm)
    unusual = [k for k, (lo, hi) in IMPLAUSIBLE.items() if z.get(k) is not None and not lo <= z[k] <= hi]
    if unusual and not body.confirm_unusual:
        raise HTTPException(status_code=422, detail="These values look unusual for the child's age. Please check the weight/height and date of birth, then confirm.")
    with _lock, _conn() as conn:
        try:
            conn.execute("INSERT INTO measurements (client_id, child_id, measured_on, weight_kg, height_cm, muac_mm, oedema, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                         (body.client_id, child["id"], on.isoformat(), body.weight_kg, body.height_cm, body.muac_mm, int(body.oedema), field_app._now()))
            dup = False
        except sqlite3.IntegrityError:
            dup = True
    kid = next(k for k in _children(awc["awc_id"]) if k["id"] == child["id"])
    return {"duplicate": dup, "child": kid}


@router.get("/children/{awc_id}")
def list_children(awc_id: str, authorization: Annotated[Optional[str], Header()] = None):
    auth.require_worker(awc_id, authorization)
    _require()
    awc = field_app._awc(awc_id)
    return {"children": _children(awc["awc_id"])}


@router.get("/summary/{awc_id}")
def summary(awc_id: str, authorization: Annotated[Optional[str], Header()] = None):
    auth.require_worker(awc_id, authorization)
    awc = field_app._awc(awc_id)
    return {"awc_id": awc["awc_id"], **summary_for(awc["awc_id"])}
