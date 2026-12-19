"""
routers/thr.py — Families confirm their take-home ration (THR)
===============================================================
Completes the proof chain: supplier -> driver (handshake) -> AWC (receipt
confirmation) -> family. When the AWW hands THR to a beneficiary she records
it in her app; the beneficiary then gets a Telugu IVR / missed-call prompt
and presses 1 (received), 2 (received less) or 3 (not received). A "less" or
"not received" answer raises a problem for the sector supervisor.

Handing over THR also records it as stock used, so the stock ledger and the
monthly report stay correct without a second entry.

Privacy:
  * a phone number is stored only with the beneficiary's recorded consent
  * phone numbers are never returned in full by any endpoint (masked)
  * withdrawing consent deletes the phone number; names are optional

In the POC the beneficiary's call is simulated on a web page; the /confirm
endpoint is shaped so an IVR provider can call it.
"""

import re
import sqlite3
import threading
from datetime import date, datetime, timedelta
from typing import Annotated, Optional

from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel, Field

from routers import auth, field_app

router = APIRouter()

CATEGORIES = {
    "PREGNANT": ("Pregnant woman", "గర్భిణీ"),
    "LACTATING": ("Lactating mother", "బాలింత"),
    "CHILD_6M_3Y": ("Child 6 months – 3 years (mother receives)", "6 నెలలు–3 ఏళ్ల పిల్లలు (తల్లికి)"),
}
THR_ITEMS = {"BALAMRUTHAM", "EGGS", "MILK", "RICE", "DAL", "OIL"}
RESPONSES = {"1": "RECEIVED", "2": "RECEIVED_LESS", "3": "NOT_RECEIVED"}
CONSENT_TEXT = {
    "te": "మీకు రేషన్ అందిందో లేదో నిర్ధారించడానికి మాత్రమే మీ ఫోన్ నంబర్ వాడతాము. ఎప్పుడైనా తొలగించమని అడగవచ్చు. మీరు అంగీకరిస్తారా?",
    "en": "Your phone number will be used only to check that you received your ration. You can ask for it to be deleted at any time. Do you agree?",
}
TE_ITEM = {"BALAMRUTHAM": "బాలామృతం", "EGGS": "గుడ్లు", "MILK": "పాలు", "RICE": "బియ్యం", "DAL": "పప్పు", "OIL": "నూనె"}
TE_UNIT = {"kg": "కిలోల", "eggs": "", "litres": "లీటర్ల", "units": ""}
UNCONFIRMED_AFTER_HOURS = 48

_lock = threading.Lock()


def _conn():
    conn = field_app._conn()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS beneficiaries (
            id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT UNIQUE, awc_id TEXT NOT NULL,
            category TEXT NOT NULL, label TEXT, phone TEXT, consent_at TEXT,
            active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, withdrawn_at TEXT);
        CREATE TABLE IF NOT EXISTS thr_distributions (
            id INTEGER PRIMARY KEY AUTOINCREMENT, client_id TEXT UNIQUE, awc_id TEXT NOT NULL,
            beneficiary_id INTEGER NOT NULL, item TEXT NOT NULL, qty REAL NOT NULL, unit TEXT,
            given_on TEXT NOT NULL, created_at TEXT NOT NULL,
            response TEXT, received_qty REAL, responded_at TEXT, channel TEXT, issue_id INTEGER);
    """)
    return conn


def mask(phone: Optional[str]) -> Optional[str]:
    return f"******{phone[-4:]}" if phone else None


def _beneficiary(conn, awc_id, bid):
    row = conn.execute("SELECT * FROM beneficiaries WHERE id = ? AND awc_id = ?", (bid, awc_id)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Beneficiary not found at this AWC")
    return row


def _public(b) -> dict:
    return {"id": b["id"], "category": b["category"], "category_label": CATEGORIES[b["category"]][0],
            "category_te": CATEGORIES[b["category"]][1], "label": b["label"], "phone": mask(b["phone"]),
            "can_confirm": bool(b["phone"] and b["active"]), "active": bool(b["active"])}


def ivr_prompt(awc_name, item, qty, unit) -> dict:
    q = int(qty) if float(qty).is_integer() else qty
    return {
        "te": (f"నమస్కారం. {awc_name} అంగన్‌వాడీ కేంద్రం నుండి మీకు {q} {TE_UNIT.get(unit, '')} {TE_ITEM.get(item, item.title())} "
               "ఇచ్చినట్లు నమోదైంది. అందితే 1, తక్కువ అందితే 2, అందకపోతే 3 నొక్కండి."),
        "en": (f"Hello. {awc_name} Anganwadi centre recorded giving you {q} {unit} of {item.title()}. "
               "Press 1 if you received it, 2 if you received less, 3 if you did not receive it."),
        "short_qty_te": "ఎంత అందిందో సంఖ్య నొక్కి, తర్వాత # నొక్కండి.",
        "short_qty_en": "Enter how much you received, then press #.",
    }


# ---------------------------------------------------------------- beneficiaries

class NewBeneficiary(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    category: str
    label: Optional[str] = Field(default=None, max_length=60, description="Optional first name, e.g. 'Lakshmi'")
    phone: Optional[str] = None
    consent: bool = False


@router.get("/consent-text")
def consent_text():
    return CONSENT_TEXT


@router.post("/beneficiaries/{awc_id}")
def add_beneficiary(awc_id: str, body: NewBeneficiary, authorization: Annotated[Optional[str], Header()] = None):
    auth.require_worker(awc_id, authorization)
    awc = field_app._awc(awc_id)
    if body.category not in CATEGORIES:
        raise HTTPException(status_code=400, detail=f"category must be one of {list(CATEGORIES)}")
    phone = None
    if body.phone:
        phone = re.sub(r"\D", "", body.phone)[-10:]
        if not re.fullmatch(r"[6-9]\d{9}", phone):
            raise HTTPException(status_code=400, detail="Enter a 10-digit Indian mobile number")
        if not body.consent:
            raise HTTPException(status_code=400, detail="Record the beneficiary's consent before saving a phone number")
    now = field_app._now()
    with _lock, _conn() as conn:
        try:
            cur = conn.execute(
                "INSERT INTO beneficiaries (client_id, awc_id, category, label, phone, consent_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (body.client_id, awc["awc_id"], body.category, (body.label or "").strip() or None, phone,
                 now if phone else None, now))
            row = conn.execute("SELECT * FROM beneficiaries WHERE id = ?", (cur.lastrowid,)).fetchone()
            dup = False
        except sqlite3.IntegrityError:
            row = conn.execute("SELECT * FROM beneficiaries WHERE client_id = ?", (body.client_id,)).fetchone()
            dup = True
    return {"beneficiary": _public(row), "duplicate": dup}


@router.get("/beneficiaries/{awc_id}")
def list_beneficiaries(awc_id: str, authorization: Annotated[Optional[str], Header()] = None):
    auth.require_worker(awc_id, authorization)
    return beneficiaries_for(awc_id)


def beneficiaries_for(awc_id: str) -> dict:
    awc = field_app._awc(awc_id)
    with _conn() as conn:
        rows = conn.execute("SELECT * FROM beneficiaries WHERE awc_id = ? AND active = 1 ORDER BY id", (awc["awc_id"],)).fetchall()
    return {"beneficiaries": [_public(r) for r in rows], "categories": [{"code": k, "en": v[0], "te": v[1]} for k, v in CATEGORIES.items()]}


@router.delete("/beneficiaries/{awc_id}/{beneficiary_id}")
def withdraw_consent(awc_id: str, beneficiary_id: int, authorization: Annotated[Optional[str], Header()] = None):
    """Beneficiary withdraws consent: phone number deleted, record kept without it."""
    auth.require_worker(awc_id, authorization)
    awc = field_app._awc(awc_id)
    with _lock, _conn() as conn:
        _beneficiary(conn, awc["awc_id"], beneficiary_id)
        conn.execute("UPDATE beneficiaries SET phone = NULL, active = 0, withdrawn_at = ? WHERE id = ?", (field_app._now(), beneficiary_id))
    return {"status": "withdrawn", "phone_deleted": True}


# ---------------------------------------------------------------- distribution

class Distribution(BaseModel):
    client_id: str = Field(min_length=6, max_length=64)
    beneficiary_id: int
    item: str
    qty: float = Field(gt=0, le=1000)
    given_on: Optional[date] = None


@router.post("/distribute/{awc_id}")
def distribute(awc_id: str, body: Distribution, authorization: Annotated[Optional[str], Header()] = None):
    """AWW hands THR to a beneficiary: recorded, counted as stock used, and queued for the family to confirm."""
    auth.require_worker(awc_id, authorization)
    awc = field_app._awc(awc_id)
    item = field_app._item(body.item)
    if item not in THR_ITEMS:
        raise HTTPException(status_code=400, detail=f"item must be one of {sorted(THR_ITEMS)}")
    given_on = field_app._entry_date(body.given_on)
    unit = field_app.ITEM_UNITS.get(item, "units")
    with _lock, _conn() as conn:
        b = _beneficiary(conn, awc["awc_id"], body.beneficiary_id)
        if not b["active"]:
            raise HTTPException(status_code=400, detail="This beneficiary is no longer active")
        try:
            cur = conn.execute(
                "INSERT INTO thr_distributions (client_id, awc_id, beneficiary_id, item, qty, unit, given_on, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (body.client_id, awc["awc_id"], b["id"], item, body.qty, unit, given_on, field_app._now()))
            did, dup = cur.lastrowid, False
        except sqlite3.IntegrityError:
            did, dup = conn.execute("SELECT id FROM thr_distributions WHERE client_id = ?", (body.client_id,)).fetchone()["id"], True
    if not dup:  # count the handover as stock used (idempotent through its own client id)
        field_app._insert("usage_log", {"client_id": f"thr-{body.client_id}", "awc_id": awc["awc_id"], "item": item,
                                        "qty": body.qty, "unit": unit, "beneficiaries_served": None,
                                        "entry_date": given_on, "created_at": field_app._now()})
    return {"distribution_id": did, "duplicate": dup, "family_will_be_asked": bool(b["phone"]),
            "phone": mask(b["phone"]), "prompt": ivr_prompt(awc["awc_name"], item, body.qty, unit)}


@router.get("/pending")
def pending(awc_id: Optional[str] = None):
    """Distributions waiting for the family's answer (masked numbers only)."""
    sql = """SELECT d.*, b.phone, b.label, b.category FROM thr_distributions d JOIN beneficiaries b ON b.id = d.beneficiary_id
             WHERE d.response IS NULL AND b.phone IS NOT NULL"""
    params = []
    if awc_id:
        sql += " AND d.awc_id = ?"
        params.append(awc_id)
    with _conn() as conn:
        rows = conn.execute(sql + " ORDER BY d.id", params).fetchall()
    out = []
    for r in rows:
        awc = field_app._awc(r["awc_id"])
        out.append({"distribution_id": r["id"], "awc_id": r["awc_id"], "awc_name": awc["awc_name"],
                    "item": r["item"], "qty": r["qty"], "unit": r["unit"], "given_on": r["given_on"],
                    "beneficiary": r["label"] or CATEGORIES[r["category"]][0], "phone": mask(r["phone"]),
                    "prompt": ivr_prompt(awc["awc_name"], r["item"], r["qty"], r["unit"])})
    return {"pending": out}


class FamilyAnswer(BaseModel):
    distribution_id: int
    digits: str
    received_qty: Optional[float] = Field(default=None, ge=0)
    channel: str = "ivr"


@router.post("/confirm")
def confirm(body: FamilyAnswer):
    response = RESPONSES.get(body.digits.strip())
    if not response:
        raise HTTPException(status_code=400, detail="Press 1 (received), 2 (received less) or 3 (not received)")
    with _conn() as conn:
        d = conn.execute("SELECT * FROM thr_distributions WHERE id = ?", (body.distribution_id,)).fetchone()
    if not d:
        raise HTTPException(status_code=404, detail="Distribution not found")
    if d["response"]:
        raise HTTPException(status_code=409, detail="The family has already answered for this ration")
    if response == "RECEIVED":
        got = d["qty"]
    elif response == "NOT_RECEIVED":
        got = 0.0
    else:
        if body.received_qty is None or body.received_qty >= d["qty"]:
            raise HTTPException(status_code=400, detail=f"Enter an amount below {d['qty']:g}")
        got = body.received_qty

    issue_id = None
    if response != "RECEIVED":
        rec = field_app._insert("issues", {
            "client_id": f"thr-dispute-{d['id']}", "awc_id": d["awc_id"],
            "category": "NOT_DELIVERED" if response == "NOT_RECEIVED" else "SHORT_DELIVERY", "item": d["item"],
            "note": f"Family reports {'not receiving' if response == 'NOT_RECEIVED' else f'receiving {got:g} of'} "
                    f"{d['qty']:g} {d['unit']} THR recorded on {d['given_on']} (distribution #{d['id']})",
            "status": "OPEN", "created_at": field_app._now()})
        issue_id = rec["id"]
    with _lock, _conn() as conn:
        conn.execute("UPDATE thr_distributions SET response = ?, received_qty = ?, responded_at = ?, channel = ?, issue_id = ? WHERE id = ?",
                     (response, got, field_app._now(), body.channel, issue_id, d["id"]))
    reply_te = {"RECEIVED": "ధన్యవాదాలు. మీ సమాధానం నమోదు చేయబడింది.",
                "RECEIVED_LESS": "ధన్యవాదాలు. తక్కువ అందిందని సూపర్‌వైజర్‌కు తెలియజేశాము.",
                "NOT_RECEIVED": "ధన్యవాదాలు. అందలేదని సూపర్‌వైజర్‌కు తెలియజేశాము."}[response]
    return {"response": response, "received_qty": got, "issue_id": issue_id, "reply_te": reply_te}


# ---------------------------------------------------------------- summaries

def summary_for(awc_id: str, since: Optional[str] = None) -> dict:
    sql = "SELECT d.*, b.phone FROM thr_distributions d JOIN beneficiaries b ON b.id = d.beneficiary_id WHERE d.awc_id = ?"
    params = [awc_id]
    if since:
        sql += " AND d.given_on >= ?"
        params.append(since)
    with _conn() as conn:
        rows = conn.execute(sql, params).fetchall()
    now = datetime.now(field_app.IST)
    given = len(rows)
    asked = [r for r in rows if r["phone"] or r["response"]]
    answered = [r for r in asked if r["response"]]
    confirmed = [r for r in answered if r["response"] == "RECEIVED"]
    disputed = [r for r in answered if r["response"] != "RECEIVED"]
    overdue = [r for r in asked if not r["response"]
               and now - datetime.fromisoformat(r["created_at"]) > timedelta(hours=UNCONFIRMED_AFTER_HOURS)]
    return {
        "given": given, "families_asked": len(asked), "answered": len(answered),
        "confirmed": len(confirmed), "disputed": len(disputed), "awaiting": len(asked) - len(answered),
        "no_answer_48h": len(overdue),
        "confirmed_pct": round(len(confirmed) / len(answered) * 100, 1) if answered else None,
        "disputes": [{"distribution_id": r["id"], "item": r["item"], "qty": r["qty"], "received_qty": r["received_qty"],
                      "unit": r["unit"], "given_on": r["given_on"], "response": r["response"], "issue_id": r["issue_id"]}
                     for r in disputed],
    }


@router.get("/summary/{awc_id}")
def summary(awc_id: str, since: Optional[str] = Query(None, description="YYYY-MM-DD")):
    awc = field_app._awc(awc_id)
    return {"awc_id": awc["awc_id"], **summary_for(awc["awc_id"], since)}
