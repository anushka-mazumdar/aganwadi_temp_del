"""
routers/receipts.py — Missed-call / IVR Receipt Confirmation
=============================================================
Lets an Anganwadi Worker (AWW) confirm a delivery from any phone:

    1 = received everything    2 = received less    3 = received nothing

Designed for the IVR / missed-call / WhatsApp-button flow so it works on
feature phones without internet. In the POC the phone is simulated in the
web UI and posts to /api/receipts/ivr.

Pending deliveries come from the department BS Kit reconciliation
(commodity_bskit): any dispatch without a confirmed receipt. Unanswered
deliveries escalate to the sector supervisor after 72 hours and to the
CDPO after 7 days.

Confirmations are stored in data/receipts.db, separate from lastmile.db,
so rebuilding the main database never loses what AWWs reported.
"""

import os
import sqlite3
import threading
from datetime import datetime, timezone, timedelta
from typing import Annotated, Optional


from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from db.build import DATA_DIR
from db.engine import query

router = APIRouter()

RECEIPTS_DB = os.path.join(DATA_DIR, "receipts.db")
IST = timezone(timedelta(hours=5, minutes=30))
SUPERVISOR_AFTER_HOURS = 72
CDPO_AFTER_HOURS = 7 * 24

RESPONSES = {
    "1": "RECEIVED_ALL",
    "2": "RECEIVED_SHORT",
    "3": "NOT_RECEIVED",
}
CHANNELS = {"ivr", "missed_call", "whatsapp", "web", "app", "handshake"}
PROOF_LABEL = {"handshake": "Delivery handshake (AWW code + driver)", "app": "AWW app confirmation"}

_lock = threading.Lock()


def _conn() -> sqlite3.Connection:
    conn = sqlite3.connect(RECEIPTS_DB)
    conn.row_factory = sqlite3.Row
    conn.execute("""
        CREATE TABLE IF NOT EXISTS receipt_confirmations (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            awc_id TEXT NOT NULL,
            commodity TEXT NOT NULL,
            batch TEXT NOT NULL,
            response TEXT NOT NULL,
            dispatched_qty INTEGER NOT NULL,
            received_qty INTEGER NOT NULL,
            channel TEXT NOT NULL,
            confirmed_at TEXT NOT NULL
        )
    """)
    return conn


def _key(awc_id, commodity, batch) -> tuple:
    """One delivery = one AWC, one item, one month batch."""
    return (str(awc_id), str(commodity or "").strip().upper(), str(batch or ""))


def _confirmations() -> dict:
    """Latest confirmation per delivery (awc_id, item, batch)."""
    with _conn() as conn:
        rows = conn.execute("SELECT * FROM receipt_confirmations ORDER BY id").fetchall()
    return {_key(r["awc_id"], r["commodity"], r["batch"]): dict(r) for r in rows}


# AWC details come from the sector master when it has the AWC, otherwise from the
# statewide AWC table, so deliveries for any district get names and projects.
_AWC_COLS = """
    COALESCE(NULLIF(m.AWCName, ''), a.awc_name) AS awc_name,
    COALESCE(NULLIF(m.Sector, ''), a.sector_name, a.block) AS sector,
    COALESCE(NULLIF(m.SectorID, ''), a.sector_id) AS sector_id,
    COALESCE(NULLIF(m.ProjectName, ''), a.project) AS project,
    COALESCE(NULLIF(m.District, ''), a.district) AS district
"""


def _dispatches() -> list[dict]:
    """Department dispatches that had no confirmed receipt in the source data."""
    return query(f"""
        SELECT b.AWCID AS awc_id, b.ItemType AS commodity, CAST(b.MonthYear AS TEXT) AS batch,
               CAST(b.DispatchQty AS INTEGER) AS dispatched_qty, b.dispatch_dt,
               b.SupplierName AS supplier, {_AWC_COLS}
        FROM commodity_bskit b
        LEFT JOIN awc_master m ON m.AWCID = b.AWCID
        LEFT JOIN awc a ON a.awc_id = b.AWCID
        WHERE b.delivery_status = 'UNCONFIRMED' AND COALESCE(b.DispatchQty, 0) > 0
        ORDER BY b.dispatch_dt, b.AWCID
    """)


def _month_label(batch: str) -> str:
    """MonthYear values like 82025 or 102025 -> 'Aug 2025'."""
    s = str(batch or "").strip()
    try:
        month, year = int(s[:-4]), int(s[-4:])
        return datetime(year, month, 1).strftime("%b %Y")
    except (ValueError, IndexError):
        return s


def delivery_scope(rows: Optional[list] = None) -> dict:
    """Describe what the delivery data covers, so no screen hard-codes it."""
    if rows is None:
        rows = query(f"""
            SELECT b.ItemType, CAST(b.MonthYear AS TEXT) AS MonthYear, b.dispatch_dt, {_AWC_COLS}
            FROM commodity_bskit b
            LEFT JOIN awc_master m ON m.AWCID = b.AWCID
            LEFT JOIN awc a ON a.awc_id = b.AWCID
        """)
    items = sorted({str(r.get("ItemType") or "").strip().title().replace("Bs Kit", "BS Kit") for r in rows if r.get("ItemType")})
    districts = sorted({r["district"] for r in rows if r.get("district")})
    months = sorted({r["MonthYear"] for r in rows if r.get("MonthYear")}, key=lambda b: (str(b)[-4:], str(b)[:-4].zfill(2)))
    dates = sorted(str(r["dispatch_dt"])[:10] for r in rows if r.get("dispatch_dt"))
    month_txt = _month_label(months[0]) if len(months) == 1 else (f"{_month_label(months[0])} – {_month_label(months[-1])}" if months else "")
    district_txt = districts[0] if len(districts) == 1 else f"{len(districts)} districts"
    return {
        "items": items, "districts": districts, "months": [_month_label(m) for m in months],
        "first_dispatch": dates[0] if dates else None, "last_dispatch": dates[-1] if dates else None,
        "deliveries": len(rows),
        "label": " · ".join(x for x in [", ".join(items), district_txt, month_txt] if x),
    }


def _escalation(hours: float) -> dict:
    if hours >= CDPO_AFTER_HOURS:
        return {"level": "CDPO", "label": "Escalated to CDPO"}
    if hours >= SUPERVISOR_AFTER_HOURS:
        return {"level": "SUPERVISOR", "label": "Sector supervisor alerted"}
    return {"level": "NONE", "label": "Awaiting AWW response"}


def _hours_since(iso: str, now: datetime) -> Optional[float]:
    try:
        return round((now - datetime.fromisoformat(iso)).total_seconds() / 3600, 1)
    except (TypeError, ValueError):
        return None


def ivr_prompt(awc_name: str, qty: int, commodity: str) -> dict:
    item = "BS Kit" if commodity.upper().replace(" ", "") == "BSKIT" else commodity
    return {
        "te": (f"నమస్కారం. {awc_name} అంగన్‌వాడీ కేంద్రానికి {qty} {item}లు పంపబడ్డాయి. "
               "అన్నీ అందితే 1 నొక్కండి. తక్కువ అందితే 2 నొక్కండి. ఏమీ అందకపోతే 3 నొక్కండి."),
        "en": (f"Hello. {qty} {item}s were sent to {awc_name} Anganwadi centre. "
               "Press 1 if you received all. Press 2 if you received less. Press 3 if nothing arrived."),
        "short_qty_te": "ఎన్ని అందాయో సంఖ్యను నొక్కి, తర్వాత # నొక్కండి.",
        "short_qty_en": "Enter how many you received, then press #.",
    }


@router.get("/pending")
def pending_receipts():
    """Dispatches still waiting for the AWW to confirm, with escalation status."""
    now = datetime.now(IST)
    confirmed = _confirmations()
    rows = []
    for d in _dispatches():
        if _key(d["awc_id"], d["commodity"], d["batch"]) in confirmed:
            continue
        hours = _hours_since(d["dispatch_dt"], now)
        rows.append({
            **d,
            "delivery_id": "|".join(_key(d["awc_id"], d["commodity"], d["batch"])),
            "month": _month_label(d["batch"]),
            "hours_since_dispatch": hours,
            "days_since_dispatch": round(hours / 24, 1) if hours is not None else None,
            "escalation": _escalation(hours or 0),
            "notify": {
                "SUPERVISOR": f"Sector supervisor, {d['sector']}",
                "CDPO": f"CDPO, {d['project']} project",
            },
            "prompt": ivr_prompt(d["awc_name"] or d["awc_id"], d["dispatched_qty"], d["commodity"]),
        })
    rows.sort(key=lambda r: r["hours_since_dispatch"] or 0, reverse=True)
    return {"pending": rows, "count": len(rows)}


class IvrInput(BaseModel):
    awc_id: str
    commodity: Optional[str] = Field(default=None, description="Item, when the AWC has more than one pending delivery")
    batch: Optional[str] = Field(default=None, description="Month batch, when the AWC has more than one pending delivery")
    digits: str = Field(description="Key pressed: 1 = all, 2 = less, 3 = nothing")
    received_qty: Optional[int] = Field(default=None, ge=0, description="Required when digits = 2")
    channel: str = "ivr"


@router.post("/ivr")
def record_ivr_response(body: IvrInput, authorization: Annotated[Optional[str], Header()] = None):
    """Record an AWW's keypad response for their pending delivery."""
    if body.channel == "app":  # from the worker app: needs her login; IVR / handshake come from trusted services
        from routers import auth
        auth.require_worker(body.awc_id, authorization)
    response = RESPONSES.get(body.digits.strip())
    if not response:
        raise HTTPException(status_code=400, detail="Press 1 (received all), 2 (received less) or 3 (received nothing).")
    if body.channel not in CHANNELS:
        raise HTTPException(status_code=400, detail=f"channel must be one of {sorted(CHANNELS)}")

    candidates = [d for d in _dispatches() if d["awc_id"] == body.awc_id.strip()
                  and (body.commodity is None or _key("", d["commodity"], "")[1] == _key("", body.commodity, "")[1])
                  and (body.batch is None or str(d["batch"]) == str(body.batch))]
    if not candidates:
        raise HTTPException(status_code=404, detail=f"No pending delivery for AWC {body.awc_id}")
    confirmed = _confirmations()
    open_ = [d for d in candidates if _key(d["awc_id"], d["commodity"], d["batch"]) not in confirmed]
    if not open_:
        raise HTTPException(status_code=409, detail="This delivery has already been confirmed.")
    dispatch = open_[0]  # oldest pending delivery first

    sent = dispatch["dispatched_qty"]
    if response == "RECEIVED_ALL":
        received = sent
    elif response == "NOT_RECEIVED":
        received = 0
    else:
        if body.received_qty is None:
            raise HTTPException(status_code=400, detail="Enter how many were received.")
        if body.received_qty >= sent:
            raise HTTPException(status_code=400, detail=f"For a short delivery, enter a number below {sent}. Press 1 if all {sent} arrived.")
        received = body.received_qty

    record = {
        "awc_id": dispatch["awc_id"],
        "commodity": dispatch["commodity"],
        "batch": dispatch["batch"],
        "response": response,
        "dispatched_qty": sent,
        "received_qty": received,
        "channel": body.channel,
        "confirmed_at": datetime.now(IST).isoformat(timespec="seconds"),
    }
    with _lock, _conn() as conn:
        cur = conn.execute(
            "INSERT INTO receipt_confirmations (awc_id, commodity, batch, response, dispatched_qty, received_qty, channel, confirmed_at) "
            "VALUES (:awc_id, :commodity, :batch, :response, :dispatched_qty, :received_qty, :channel, :confirmed_at)",
            record,
        )
        record["id"] = cur.lastrowid

    people = query(
        "SELECT COALESCE(child_6m_3_count, 0) + COALESCE(child_3y_6_count, 0) AS children, "
        "COALESCE(pw_count, 0) + COALESCE(lm_count, 0) AS women FROM awc WHERE awc_id = ? "
        "AND COALESCE(child_6m_3_count, child_3y_6_count, pw_count, lm_count) IS NOT NULL",
        (dispatch["awc_id"],),
    )
    affected = ""
    if people:
        share = (sent - received) / sent
        children, women = round(people[0]["children"] * share), round(people[0]["women"] * share)
        affected = f" About {children} children and {women} pregnant or lactating women at this AWC are affected."
    follow_up = {
        "RECEIVED_ALL": None,
        "RECEIVED_SHORT": f"Short delivery: {sent - received} of {sent} missing.{affected} Supervisor, {dispatch['sector']}, notified to verify with supplier {dispatch['supplier']}.",
        "NOT_RECEIVED": f"Nothing received.{affected} CDPO, {dispatch['project']} project, notified to trace {sent} kits with supplier {dispatch['supplier']}.",
    }[response]
    reply_te = {
        "RECEIVED_ALL": "ధన్యవాదాలు. మీ రసీదు నమోదు చేయబడింది.",
        "RECEIVED_SHORT": "ధన్యవాదాలు. తక్కువ సరఫరా నమోదు చేయబడింది. సూపర్‌వైజర్‌కు తెలియజేశాము.",
        "NOT_RECEIVED": "ధన్యవాదాలు. సరఫరా అందలేదని నమోదు చేయబడింది. CDPO కి తెలియజేశాము.",
    }[response]
    return {"confirmation": record, "follow_up": follow_up, "reply_te": reply_te,
            "awc_name": dispatch["awc_name"], "sector": dispatch["sector"]}


@router.get("/confirmations")
def list_confirmations():
    """All AWW responses, newest first, with AWC details."""
    with _conn() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM receipt_confirmations ORDER BY id DESC").fetchall()]
    for r in rows:
        m = query(f"SELECT {_AWC_COLS} FROM awc a LEFT JOIN awc_master m ON m.AWCID = a.awc_id WHERE a.awc_id = ?", (r["awc_id"],))
        m = m[0] if m else {}
        r["awc_name"], r["sector"], r["project"] = m.get("awc_name"), m.get("sector"), m.get("project")
    return {"confirmations": rows}


@router.get("/summary")
def receipts_summary():
    dispatches = _dispatches()
    confirmed = _confirmations()
    responses = [confirmed[k] for k in (_key(d["awc_id"], d["commodity"], d["batch"]) for d in dispatches) if k in confirmed]
    pending = pending_receipts()["pending"]
    return {
        "awaiting_confirmation_at_start": len(dispatches),
        "confirmed_by_aww": len(responses),
        "received_all": sum(1 for r in responses if r["response"] == "RECEIVED_ALL"),
        "received_short": sum(1 for r in responses if r["response"] == "RECEIVED_SHORT"),
        "not_received": sum(1 for r in responses if r["response"] == "NOT_RECEIVED"),
        "items_missing_reported": sum(r["dispatched_qty"] - r["received_qty"] for r in responses),
        "still_pending": len(pending),
        "escalated_to_supervisor": sum(1 for p in pending if p["escalation"]["level"] == "SUPERVISOR"),
        "escalated_to_cdpo": sum(1 for p in pending if p["escalation"]["level"] == "CDPO"),
        "scope": delivery_scope(),
    }


AWW_STATUS = {"RECEIVED_ALL": "DELIVERED", "RECEIVED_SHORT": "SHORT_RECEIPT", "NOT_RECEIVED": "RECEIPT_ZERO_QTY"}


def bskit_rows_with_aww() -> list[dict]:
    """
    Department BS Kit records with AWW phone responses applied to rows the
    department had left unconfirmed. Joined to the AWC master (names) and the
    statewide AWC table (beneficiary counts).
    """
    rows = [dict(r) for r in _bskit_base()]  # copies: worker responses are applied below
    aww = _confirmations()
    for r in rows:
        c = aww.get(_key(r["AWCID"], r["ItemType"], r["MonthYear"]))
        if r["delivery_status"] == "UNCONFIRMED" and c:
            r["delivery_status"] = AWW_STATUS[c["response"]]
            r["ReceivedQty"] = c["received_qty"]
            r["confirmed_by"] = PROOF_LABEL.get(c["channel"], "AWW phone confirmation")
            r["receipt_dt"] = c["confirmed_at"]
    return rows


_base_cache: dict = {}


def _bskit_base() -> list[dict]:
    """The department rows joined to the AWC tables, read once per database build."""
    from db import engine as db_engine
    v = db_engine._db_version
    if _base_cache.get("v") != v:
        _base_cache.update(v=v, rows=_bskit_query())
    return _base_cache["rows"]


def _bskit_query() -> list[dict]:
    rows = query(f"""
        SELECT b.AWCID, b.ItemType, CAST(b.MonthYear AS TEXT) AS MonthYear, b.IndentQty, b.DispatchQty,
               b.ReceivedQty, b.delivery_status, b.transit_duration_days, b.dispatch_dt, b.receipt_dt,
               b.SupplierID, b.SupplierName, {_AWC_COLS},
               a.pw_count, a.lm_count, a.child_6m_3_count, a.child_3y_6_count, a.total_beneficiaries
        FROM commodity_bskit b
        LEFT JOIN awc_master m ON m.AWCID = b.AWCID
        LEFT JOIN awc a ON a.awc_id = b.AWCID
    """)
    for r in rows:  # legacy key names used by the dashboard, impact and pay-on-proof
        r["AWCName"], r["Sector"], r["SectorID"] = r["awc_name"], r["sector"], r["sector_id"]
        r["ProjectName"], r["District"] = r["project"], r["district"]
    return rows
