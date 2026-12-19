"""
routers/field_app.py — Anganwadi Worker app (pilot) + stock ledger + delivery handshake
========================================================================================
For the pilot AWCs, the Anganwadi Worker (AWW) uses a simple Telugu mobile page:

  * confirm pending deliveries (all / less / nothing)  -> routers/receipts.py
  * record stock received outside department records    (stock-in)
  * record what was used each day                        (usage)
  * report a problem (short, spoiled, poor quality ...)  (issues)

Every write carries a client_id generated on the phone, so an entry queued
offline and sent twice is stored once.

Unique features built on that live data:

  Stock ledger & stock-out early warning
      on hand = confirmed receipts + stock-in - usage, per item.
      Days left = on hand / average daily use (recent usage, or the ration
      norm x beneficiaries when there is no usage history yet).
      Suggested indent for next month = expected use - on hand.

  Delivery handshake code
      Each pending delivery has a 6-digit code shown only in the AWW's app.
      She gives it to the driver after counting the stock; the driver enters
      it with the quantity handed over. The delivery is then confirmed with
      proof that both were present, which Pay-on-Proof treats as the
      strongest evidence.

Data is stored in data/field_reports.db (shared with location checks),
separate from lastmile.db.
"""

import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import threading
from datetime import date, datetime, timedelta, timezone
from typing import Annotated, Optional


from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from db.engine import query
from routers import impact, locations, receipts, storage_fit

router = APIRouter()

IST = timezone(timedelta(hours=5, minutes=30))
LOW_STOCK_DAYS = 7
USAGE_WINDOW_DAYS = 14
FEEDING_DAYS = impact.NORMS["feeding_days_per_month"]["value"]

ITEM_UNITS = {"BS KIT": "kits", "BALAMRUTHAM": "kg", "EGGS": "eggs", "MILK": "litres",
              "RICE": "kg", "DAL": "kg", "OIL": "litres", "P. OIL": "litres"}
# Daily need per beneficiary when there is no usage history yet (POC assumptions, see impact.NORMS).
DAILY_NORM = {
    "BALAMRUTHAM": ("child_6m_3", impact.NORMS["balamrutham_kg_per_child_month"]["value"] / 30),
    "EGGS": ("all", impact.NORMS["eggs_per_beneficiary_month"]["value"] / FEEDING_DAYS),
    "MILK": ("women", impact.NORMS["milk_ml_per_beneficiary_day"]["value"] / 1000),
}
ISSUE_CATEGORIES = {
    "SHORT_DELIVERY": ("Short delivery", "తక్కువ సరఫరా"),
    "NOT_DELIVERED": ("Not delivered", "సరఫరా అందలేదు"),
    "SPOILED": ("Spoiled / expired stock", "పాడైన సరుకు"),
    "POOR_QUALITY": ("Poor quality", "నాణ్యత లేదు"),
    "STORAGE": ("Storage problem (rats, leaks, theft)", "నిల్వ సమస్య"),
    "OTHER": ("Other", "ఇతర"),
}

_lock = threading.Lock()


def _auth(awc_id, authorization):
    from routers import auth  # auth builds on this module's storage
    auth.require_worker(awc_id, authorization)


# ---------------------------------------------------------------- storage

def _conn() -> sqlite3.Connection:
    conn = sqlite3.connect(locations.FIELD_DB)
    conn.row_factory = sqlite3.Row
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS pilot_centres (awc_id TEXT PRIMARY KEY, added_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS stock_in (
            id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT UNIQUE, awc_id TEXT NOT NULL,
            item TEXT NOT NULL, qty REAL NOT NULL, unit TEXT, source TEXT, entry_date TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS usage_log (
            id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT UNIQUE, awc_id TEXT NOT NULL,
            item TEXT NOT NULL, qty REAL NOT NULL, unit TEXT, beneficiaries_served INTEGER,
            entry_date TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS issues (
            id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT UNIQUE, awc_id TEXT NOT NULL,
            category TEXT NOT NULL, item TEXT, note TEXT, status TEXT NOT NULL DEFAULT 'OPEN',
            created_at TEXT NOT NULL, resolved_at TEXT, resolution TEXT);
        CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    """)
    # Upgrade databases created before expiry tracking existed.
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(stock_in)")}
    if "expiry_date" not in cols:
        conn.execute("ALTER TABLE stock_in ADD COLUMN expiry_date TEXT")
    return conn


def _now():
    return datetime.now(IST).isoformat(timespec="seconds")


def _item(name: str) -> str:
    return re.sub(r"\s+", " ", str(name or "").strip().upper())


def _count(*values):
    """Beneficiary count, or None where the department's data does not have it."""
    return None if all(v is None for v in values) else int(sum(v or 0 for v in values))


def _awc(awc_id: str) -> dict:
    rows = query("""
        SELECT a.awc_id, a.awc_name, a.district, a.project, COALESCE(a.sector_name, a.block) AS sector, a.block,
               a.pw_count, a.lm_count, a.child_6m_3_count, a.child_3y_6_count, a.total_beneficiaries,
               a.electricity, a.drinking_water, a.build_type, a.compound_wall, a.lat, a.lon, a.geo_confidence
        FROM awc a WHERE a.awc_id = ?
    """, (str(awc_id).strip(),))
    if not rows:
        raise HTTPException(status_code=404, detail=f"Unknown AWC {awc_id}")
    return rows[0]


def _insert(table: str, record: dict) -> dict:
    cols = ", ".join(record)
    marks = ", ".join(f":{k}" for k in record)
    with _lock, _conn() as conn:
        try:
            cur = conn.execute(f"INSERT INTO {table} ({cols}) VALUES ({marks})", record)
            return {**record, "id": cur.lastrowid, "duplicate": False}
        except sqlite3.IntegrityError:
            row = conn.execute(f"SELECT * FROM {table} WHERE client_id = ?", (record["client_id"],)).fetchone()
            return {**dict(row), "duplicate": True}


# ---------------------------------------------------------------- handshake codes

def _secret() -> bytes:
    env = os.environ.get("LASTMILE_HANDSHAKE_SECRET")
    if env:
        return env.encode()
    with _lock, _conn() as conn:
        row = conn.execute("SELECT value FROM settings WHERE key = 'handshake_secret'").fetchone()
        if row:
            return row["value"].encode()
        value = secrets.token_hex(32)
        conn.execute("INSERT INTO settings (key, value) VALUES ('handshake_secret', ?)", (value,))
        return value.encode()


def handshake_code(awc_id, commodity, batch) -> str:
    msg = "|".join(receipts._key(awc_id, commodity, batch)).encode()
    digest = hmac.new(_secret(), msg, hashlib.sha256).hexdigest()
    return f"{int(digest[:12], 16) % 1_000_000:06d}"


# ---------------------------------------------------------------- stock ledger

def stock_ledger(awc_id: str, today: Optional[date] = None) -> list[dict]:
    today = today or datetime.now(IST).date()
    awc = _awc(awc_id)
    ledger = {}

    def entry(item):
        it = _item(item)
        return ledger.setdefault(it, {"item": it, "unit": ITEM_UNITS.get(it, "units"),
                                      "received": 0.0, "received_department": 0.0, "received_aww": 0.0,
                                      "used": 0.0, "used_recent": 0.0, "usage_days": set()})

    for r in receipts.bskit_rows_with_aww():
        if r["AWCID"] != awc["awc_id"] or r["delivery_status"] not in ("DELIVERED", "SHORT_RECEIPT", "RECEIPT_ZERO_QTY"):
            continue
        qty = float(r["ReceivedQty"] or 0)
        e = entry(r["ItemType"])
        e["received"] += qty
        e["received_department"] += qty

    since = (today - timedelta(days=USAGE_WINDOW_DAYS)).isoformat()
    with _conn() as conn:
        for r in conn.execute("SELECT item, qty FROM stock_in WHERE awc_id = ?", (awc["awc_id"],)):
            e = entry(r["item"])
            e["received"] += r["qty"]
            e["received_aww"] += r["qty"]
        for r in conn.execute("SELECT item, qty, entry_date FROM usage_log WHERE awc_id = ?", (awc["awc_id"],)):
            e = entry(r["item"])
            e["used"] += r["qty"]
            if r["entry_date"] >= since:
                e["used_recent"] += r["qty"]
                e["usage_days"].add(r["entry_date"])

    people = {
        "child_6m_3": int(awc["child_6m_3_count"] or 0),
        "women": int(awc["pw_count"] or 0) + int(awc["lm_count"] or 0),
        "all": int(awc["total_beneficiaries"] or 0),
    }
    out = []
    for it, e in sorted(ledger.items()):
        on_hand = round(e["received"] - e["used"], 1)
        if e["usage_days"]:
            daily = e["used_recent"] / max(len(e["usage_days"]), 1)
            basis = f"average of the last {len(e['usage_days'])} days of recorded use"
        elif it in DAILY_NORM and people[DAILY_NORM[it][0]] > 0:
            who, per = DAILY_NORM[it]
            daily = people[who] * per
            basis = "ration norm x beneficiaries (no usage recorded yet)"
        else:
            daily, basis = 0.0, "no usage recorded yet"
        days_left = round(on_hand / daily, 1) if daily > 0 else None
        if on_hand <= 0:
            status = "OUT"
        elif days_left is not None and days_left < LOW_STOCK_DAYS:
            status = "LOW"
        else:
            status = "OK"
        need_next_month = daily * FEEDING_DAYS
        out.append({
            "item": it, "unit": e["unit"],
            "received": round(e["received"], 1), "received_department": round(e["received_department"], 1),
            "received_aww": round(e["received_aww"], 1), "used": round(e["used"], 1), "on_hand": on_hand,
            "daily_use": round(daily, 2), "daily_use_basis": basis, "days_left": days_left,
            "runs_out_on": (today + timedelta(days=int(days_left))).isoformat() if days_left is not None and on_hand > 0 else None,
            "status": status,
            "suggested_indent": max(0, round(need_next_month - max(on_hand, 0))) if daily > 0 else None,
        })
    return out


# ---------------------------------------------------------------- expiry (first-expiry, first-out)

PERISHABLE = {"EGGS", "MILK"}
USE_FIRST_DAYS = {"perishable": 2, "other": 7}


def expiry_batches(awc_id: str, today: Optional[date] = None, ledger: Optional[list] = None) -> dict:
    """
    What is left of each batch, assuming the oldest-expiring stock is used first
    (what the AWW is told to do), and which batches need action:

      EXPIRED              past its expiry date with stock left: remove from use
      USE_FIRST            expires within 2 days (eggs, milk) or 7 days (others)
      WILL_EXPIRE_UNUSED   at the current rate of use, part of it will not be used
                           before it expires: move it to another AWC or adjust the indent

    Department deliveries carry no expiry date, so they are counted after dated
    batches. Limitation: use recorded before a batch arrived may be allocated to it.
    """
    today = today or datetime.now(IST).date()
    awc = _awc(awc_id)
    ledger = {s["item"]: s for s in (ledger if ledger is not None else stock_ledger(awc["awc_id"], today))}
    batches = {}
    with _conn() as conn:
        for r in conn.execute("SELECT id, item, qty, unit, source, entry_date, expiry_date FROM stock_in WHERE awc_id = ?", (awc["awc_id"],)):
            batches.setdefault(r["item"], []).append({
                "batch_id": f"in-{r['id']}", "item": r["item"], "qty": r["qty"], "unit": r["unit"],
                "source": r["source"], "received": r["entry_date"], "expiry_date": r["expiry_date"]})
        used = {r["item"]: r["q"] for r in conn.execute("SELECT item, SUM(qty) AS q FROM usage_log WHERE awc_id = ? GROUP BY item", (awc["awc_id"],))}
    for r in receipts.bskit_rows_with_aww():
        if r["AWCID"] == awc["awc_id"] and r["delivery_status"] in ("DELIVERED", "SHORT_RECEIPT") and float(r["ReceivedQty"] or 0) > 0:
            it = _item(r["ItemType"])
            batches.setdefault(it, []).append({
                "batch_id": f"dept-{r['MonthYear']}", "item": it, "qty": float(r["ReceivedQty"]), "unit": ITEM_UNITS.get(it, "units"),
                "source": r.get("SupplierName"), "received": (r.get("dispatch_dt") or "")[:10] or None, "expiry_date": None})

    out, alerts = [], []
    for it, bs in batches.items():
        bs.sort(key=lambda b: (b["expiry_date"] is None, b["expiry_date"] or "", b["received"] or ""))
        left_to_allocate = float(used.get(it, 0))
        daily = (ledger.get(it) or {}).get("daily_use") or 0
        threshold = USE_FIRST_DAYS["perishable" if it in PERISHABLE else "other"]
        queued_before = 0.0  # stock that will be used before this batch (first-expiry, first-out)
        for b in bs:
            take = min(b["qty"], left_to_allocate)
            left_to_allocate -= take
            b["remaining"] = round(b["qty"] - take, 1)
            if b["remaining"] <= 0:
                continue
            b["days_to_expiry"] = (date.fromisoformat(b["expiry_date"]) - today).days if b["expiry_date"] else None
            b["status"], b["at_risk_qty"] = "OK", 0
            if b["days_to_expiry"] is not None:
                if b["days_to_expiry"] < 0:
                    b["status"], b["at_risk_qty"] = "EXPIRED", b["remaining"]
                else:
                    usable = max(0.0, daily * (b["days_to_expiry"] + 1) - queued_before) if daily > 0 else 0.0
                    at_risk = round(max(0.0, b["remaining"] - usable), 1)
                    if daily > 0 and at_risk > 0:
                        b["status"], b["at_risk_qty"] = "WILL_EXPIRE_UNUSED", at_risk
                    elif b["days_to_expiry"] <= threshold:
                        b["status"] = "USE_FIRST"
            queued_before += b["remaining"]
            out.append(b)
            if b["status"] != "OK":
                alerts.append(b)
    order = {"EXPIRED": 0, "WILL_EXPIRE_UNUSED": 1, "USE_FIRST": 2}
    alerts.sort(key=lambda a: (order[a["status"]], a["days_to_expiry"] if a["days_to_expiry"] is not None else 9999))
    return {"batches": out, "alerts": alerts}


def stock_with_expiry(awc_id: str, today: Optional[date] = None) -> dict:
    """
    Stock ledger where days left, run-out date, status and indent count only stock
    that can still be used: expired stock, and stock that will expire before it
    can be used, are taken out.
    """
    today = today or datetime.now(IST).date()
    ledger = stock_ledger(awc_id, today)
    exp = expiry_batches(awc_id, today, ledger)
    lost = {}
    for a in exp["alerts"]:
        if a["status"] in ("EXPIRED", "WILL_EXPIRE_UNUSED"):
            lost[a["item"]] = lost.get(a["item"], 0) + a["at_risk_qty"]
    for s in ledger:
        s["expired_or_at_risk"] = round(lost.get(s["item"], 0), 1)
        usable = round(s["on_hand"] - s["expired_or_at_risk"], 1)
        s["usable_on_hand"] = usable
        if s["expired_or_at_risk"] and s["daily_use"] > 0:
            s["days_left"] = round(max(usable, 0) / s["daily_use"], 1)
            s["runs_out_on"] = (today + timedelta(days=int(s["days_left"]))).isoformat() if usable > 0 else None
            s["status"] = "OUT" if usable <= 0 else ("LOW" if s["days_left"] < LOW_STOCK_DAYS else "OK")
            s["suggested_indent"] = max(0, round(s["daily_use"] * FEEDING_DAYS - max(usable, 0)))
    return {"stock": ledger, **exp}


@router.get("/centre/{awc_id}/batches")
def centre_batches(awc_id: str, authorization: Annotated[Optional[str], Header()] = None):
    _auth(awc_id, authorization)
    return expiry_batches(awc_id)


# ---------------------------------------------------------------- pilot centres

def _thr_summary(awc_id):
    from routers import thr  # thr builds on this module
    return thr.summary_for(awc_id)


def _growth_summary(awc_id: str) -> dict:
    from routers import growth
    s = growth.summary_for(awc_id)
    return {k: s[k] for k in ("children", "measured", "by_status", "with_flag", "available")} | {
        "needing_attention": [{k: c[k] for k in ("id", "label", "status", "status_en", "action_en", "age_months")} for c in s["needing_attention"]]}


def _thr_for_app(awc_id: str) -> dict:
    from routers import growth, thr
    g = growth.summary_for(awc_id)
    bens = thr.beneficiaries_for(awc_id)
    priority = set(g["priority_mothers"])
    for b in bens["beneficiaries"]:
        b["priority_child"] = b["id"] in priority
    bens["beneficiaries"].sort(key=lambda b: not b["priority_child"])
    return {"thr": {**bens, "summary": thr.summary_for(awc_id), "items": sorted(thr.THR_ITEMS), "consent_text": thr.CONSENT_TEXT},
            "growth": {"children": growth._children(awc_id) if growth.available() else [],
                       "summary": {k: g[k] for k in ("children", "measured", "by_status")},
                       "available": g["available"], "reason": g["reason"]}}


def _proof_chain(awc_id: str) -> dict:
    """Supplier -> driver -> AWC -> families, for one centre."""
    rows = [r for r in receipts.bskit_rows_with_aww() if r["AWCID"] == awc_id and float(r["DispatchQty"] or 0) > 0]
    t = _thr_summary(awc_id)
    return {
        "deliveries": len(rows),
        "handshake_verified": sum(1 for r in rows if (r.get("confirmed_by") or "").startswith("Delivery handshake")),
        "awc_confirmed": sum(1 for r in rows if r["delivery_status"] != "UNCONFIRMED"),
        "thr_given": t["given"],
        "family_confirmed": t["confirmed"],
        "family_disputed": t["disputed"],
    }


class PilotList(BaseModel):
    awc_ids: list[str]


def pilot_ids() -> list[str]:
    with _conn() as conn:
        return [r["awc_id"] for r in conn.execute("SELECT awc_id FROM pilot_centres ORDER BY added_at, awc_id")]


@router.put("/pilot")
def set_pilot(body: PilotList):
    ids = [str(a).strip() for a in body.awc_ids if str(a).strip()]
    if not 1 <= len(ids) <= 50:
        raise HTTPException(status_code=400, detail="Give between 1 and 50 AWC IDs")
    for a in ids:
        _awc(a)
    with _lock, _conn() as conn:
        conn.execute("DELETE FROM pilot_centres")
        conn.executemany("INSERT INTO pilot_centres (awc_id, added_at) VALUES (?, ?)", [(a, _now()) for a in ids])
    return pilot_overview()


@router.get("/pilot")
def pilot_overview():
    """Status of every pilot centre, for the officials' view."""
    centres = []
    pending = receipts.pending_receipts()["pending"]
    with _conn() as conn:
        issues = conn.execute("SELECT awc_id, COUNT(*) AS n FROM issues WHERE status = 'OPEN' GROUP BY awc_id").fetchall()
        last = conn.execute("""
            SELECT awc_id, MAX(created_at) AS t FROM (
                SELECT awc_id, created_at FROM stock_in UNION ALL SELECT awc_id, created_at FROM usage_log
                UNION ALL SELECT awc_id, created_at FROM issues) GROUP BY awc_id""").fetchall()
    open_issues = {r["awc_id"]: r["n"] for r in issues}
    last_activity = {r["awc_id"]: r["t"] for r in last}
    # Weighings, children added, THR handovers and beneficiaries also count as activity.
    # Opening the growth and THR connections creates their tables if they do not exist yet.
    from routers import growth, thr
    thr._conn().close()
    with growth._conn() as gconn:
        more = gconn.execute("""
            SELECT awc_id, MAX(t) AS t FROM (
                SELECT c.awc_id, m.created_at AS t FROM measurements m JOIN children c ON c.id = m.child_id
                UNION ALL SELECT awc_id, created_at FROM children
                UNION ALL SELECT awc_id, created_at FROM thr_distributions
                UNION ALL SELECT awc_id, created_at FROM beneficiaries) GROUP BY awc_id""").fetchall()
    for r in more:
        if r["t"] and r["t"] > last_activity.get(r["awc_id"], ""):
            last_activity[r["awc_id"]] = r["t"]
    for c in receipts._confirmations().values():
        if c["confirmed_at"] > last_activity.get(c["awc_id"], ""):
            last_activity[c["awc_id"]] = c["confirmed_at"]
    for a in pilot_ids():
        awc = _awc(a)
        sx = stock_with_expiry(a)
        ledger = sx["stock"]
        centres.append({
            "awc_id": a, "awc_name": awc["awc_name"], "project": awc["project"], "sector": awc["sector"],
            "district": awc["district"], "children": _count(awc["child_6m_3_count"], awc["child_3y_6_count"]),
            "pending_deliveries": sum(1 for p in pending if p["awc_id"] == a),
            "stock_alerts": [s for s in ledger if s["status"] != "OK"],
            "expiry_alerts": sx["alerts"],
            "thr": _thr_summary(a),
            "growth": _growth_summary(a),
            "proof_chain": _proof_chain(a),
            "open_issues": open_issues.get(a, 0),
            "last_activity": last_activity.get(a),
        })
    return {"centres": centres}


# ---------------------------------------------------------------- AWW app

@router.get("/centre/{awc_id}")
def centre(awc_id: str, authorization: Annotated[Optional[str], Header()] = None):
    """Everything the AWW's app shows for her centre."""
    _auth(awc_id, authorization)
    awc = _awc(awc_id)
    pending = [p for p in receipts.pending_receipts()["pending"] if p["awc_id"] == awc["awc_id"]]
    for p in pending:
        p["handshake_code"] = handshake_code(p["awc_id"], p["commodity"], p["batch"])
    plan = None
    if storage_fit.available():
        sf = storage_fit._df().set_index("awc_id")
        plan = sf.loc[awc["awc_id"], "delivery_plan"] if awc["awc_id"] in sf.index else None
    with _conn() as conn:
        issues = [dict(r) for r in conn.execute(
            "SELECT * FROM issues WHERE awc_id = ? ORDER BY id DESC LIMIT 20", (awc["awc_id"],))]
        recent_use = [dict(r) for r in conn.execute(
            "SELECT item, qty, unit, entry_date, beneficiaries_served FROM usage_log WHERE awc_id = ? ORDER BY entry_date DESC, id DESC LIMIT 10",
            (awc["awc_id"],))]
    fixed = locations.accepted_locations()
    return {
        "awc": {**awc, "children": _count(awc["child_6m_3_count"], awc["child_3y_6_count"]),
                "women": _count(awc["pw_count"], awc["lm_count"])},
        "is_pilot": awc["awc_id"] in pilot_ids(),
        "pending_deliveries": pending,
        **stock_with_expiry(awc["awc_id"]),
        "issues": issues,
        "recent_usage": recent_use,
        "delivery_plan": storage_fit.PLANS.get(plan) if plan else None,
        "location_confirmed": awc["awc_id"] in fixed,
        "location_needs_check": awc["geo_confidence"] == "low",
        "issue_categories": [{"code": k, "en": v[0], "te": v[1]} for k, v in ISSUE_CATEGORIES.items()],
        **_thr_for_app(awc["awc_id"]),
        "items": sorted(set(ITEM_UNITS) - {"P. OIL"}),
        "units": ITEM_UNITS,
    }


class StockIn(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    item: str
    qty: float = Field(gt=0, le=100000)
    unit: Optional[str] = None
    source: Optional[str] = Field(default=None, max_length=120)
    entry_date: Optional[date] = None
    expiry_date: Optional[date] = Field(default=None, description="Use-by / expiry date printed on the pack")


class Usage(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    item: str
    qty: float = Field(gt=0, le=100000)
    unit: Optional[str] = None
    beneficiaries_served: Optional[int] = Field(default=None, ge=0, le=2000)
    entry_date: Optional[date] = None


class Issue(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    category: str
    item: Optional[str] = None
    note: Optional[str] = Field(default=None, max_length=500)


def _entry_date(d: Optional[date]) -> str:
    today = datetime.now(IST).date()
    d = d or today
    if d > today or d < today - timedelta(days=60):
        raise HTTPException(status_code=400, detail="Date must be within the last 60 days and not in the future")
    return d.isoformat()


@router.post("/centre/{awc_id}/stock-in")
def add_stock_in(awc_id: str, body: StockIn, authorization: Annotated[Optional[str], Header()] = None):
    _auth(awc_id, authorization)
    awc = _awc(awc_id)
    it = _item(body.item)
    received = _entry_date(body.entry_date)
    expiry = None
    if body.expiry_date:
        if body.expiry_date.isoformat() < received:
            raise HTTPException(status_code=400, detail="Expiry date is before the date received. Do not use this stock; report it as a problem instead.")
        if body.expiry_date > date.fromisoformat(received) + timedelta(days=3 * 365):
            raise HTTPException(status_code=400, detail="Expiry date is more than 3 years away. Please check the date on the pack.")
        expiry = body.expiry_date.isoformat()
    rec = _insert("stock_in", {"client_id": body.client_id, "awc_id": awc["awc_id"], "item": it, "qty": body.qty,
                               "unit": body.unit or ITEM_UNITS.get(it, "units"), "source": body.source,
                               "entry_date": received, "expiry_date": expiry, "created_at": _now()})
    return {"saved": rec, "stock": next((s for s in stock_ledger(awc["awc_id"]) if s["item"] == it), None),
            "expiry_alerts": [a for a in expiry_batches(awc["awc_id"])["alerts"] if a["item"] == it]}


@router.post("/centre/{awc_id}/usage")
def add_usage(awc_id: str, body: Usage, authorization: Annotated[Optional[str], Header()] = None):
    _auth(awc_id, authorization)
    awc = _awc(awc_id)
    it = _item(body.item)
    rec = _insert("usage_log", {"client_id": body.client_id, "awc_id": awc["awc_id"], "item": it, "qty": body.qty,
                                "unit": body.unit or ITEM_UNITS.get(it, "units"), "beneficiaries_served": body.beneficiaries_served,
                                "entry_date": _entry_date(body.entry_date), "created_at": _now()})
    stock = next((s for s in stock_ledger(awc["awc_id"]) if s["item"] == it), None)
    warning = None
    if stock and stock["on_hand"] < 0:
        warning = f"More {it.title()} used than recorded as received ({stock['on_hand']} {stock['unit']}). Record any stock received."
    return {"saved": rec, "stock": stock, "warning": warning}


@router.post("/centre/{awc_id}/issue")
def report_issue(awc_id: str, body: Issue, authorization: Annotated[Optional[str], Header()] = None):
    _auth(awc_id, authorization)
    awc = _awc(awc_id)
    if body.category not in ISSUE_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"category must be one of {list(ISSUE_CATEGORIES)}")
    rec = _insert("issues", {"client_id": body.client_id, "awc_id": awc["awc_id"], "category": body.category,
                             "item": _item(body.item) if body.item else None, "note": body.note,
                             "status": "OPEN", "created_at": _now()})
    return {"saved": rec, "notify": f"Sector supervisor, {awc['sector']}"}


@router.get("/issues")
def list_issues(status: str = Query("OPEN"), awc_id: Optional[str] = None):
    sql, params = "SELECT * FROM issues WHERE 1=1", []
    if status != "ALL":
        sql += " AND status = ?"
        params.append(status)
    if awc_id:
        sql += " AND awc_id = ?"
        params.append(awc_id)
    with _conn() as conn:
        rows = [dict(r) for r in conn.execute(sql + " ORDER BY id DESC LIMIT 500", params)]
    for r in rows:
        a = query("SELECT awc_name, project, district FROM awc WHERE awc_id = ?", (r["awc_id"],))
        r.update(a[0] if a else {})
        r["category_label"] = ISSUE_CATEGORIES.get(r["category"], (r["category"],))[0]
    return {"issues": rows}


class Resolve(BaseModel):
    resolution: str = Field(min_length=3, max_length=500)


@router.post("/issues/{issue_id}/resolve")
def resolve_issue(issue_id: int, body: Resolve):
    with _lock, _conn() as conn:
        cur = conn.execute("UPDATE issues SET status = 'RESOLVED', resolved_at = ?, resolution = ? WHERE id = ? AND status = 'OPEN'",
                           (_now(), body.resolution, issue_id))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="Open issue not found")
    return {"status": "RESOLVED", "id": issue_id}


# ---------------------------------------------------------------- driver handshake

class Handshake(BaseModel):
    awc_id: str
    code: str = Field(pattern=r"^\d{6}$")
    qty_delivered: int = Field(ge=0)
    driver: Optional[str] = Field(default=None, max_length=80)
    vehicle: Optional[str] = Field(default=None, max_length=20)


@router.post("/handshake")
def driver_handshake(body: Handshake):
    """Driver closes a delivery with the code the AWW gave after counting the stock."""
    pending = [p for p in receipts.pending_receipts()["pending"] if p["awc_id"] == body.awc_id.strip()]
    if not pending:
        raise HTTPException(status_code=404, detail="No pending delivery for this AWC")
    match = next((p for p in pending if hmac.compare_digest(handshake_code(p["awc_id"], p["commodity"], p["batch"]), body.code)), None)
    if not match:
        raise HTTPException(status_code=403, detail="Code does not match. Ask the Anganwadi worker for the code shown in her app.")
    sent = match["dispatched_qty"]
    if body.qty_delivered > sent:
        raise HTTPException(status_code=400, detail=f"Only {sent} were dispatched for this delivery")
    digits = "1" if body.qty_delivered == sent else ("3" if body.qty_delivered == 0 else "2")
    res = receipts.record_ivr_response(receipts.IvrInput(
        awc_id=match["awc_id"], commodity=match["commodity"], batch=match["batch"], digits=digits,
        received_qty=body.qty_delivered if digits == "2" else None, channel="handshake"))
    return {"status": "DELIVERY_CLOSED", "verified_by": "AWW handshake code", "driver": body.driver, "vehicle": body.vehicle, **res}
