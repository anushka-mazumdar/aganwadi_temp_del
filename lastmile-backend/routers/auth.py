"""
routers/auth.py — Anganwadi Worker login with a one-time code (OTP)
====================================================================
Protects each centre's data in the worker app (handshake codes, stock,
problems, mothers and children). An official registers the AWW's mobile
number for the centre; the AWW logs in with the centre code and a 6-digit
code sent to that number, and stays logged in on that phone for 30 days.

  * code valid for 5 minutes, 5 wrong attempts, 3 codes per 10 minutes
  * codes and session tokens are stored only as SHA-256 hashes
  * a session is tied to one AWC: it cannot read or write another centre

OTP delivery (LASTMILE_OTP_MODE):
  "demo" (default)  no SMS provider is connected, so the code is returned in
                    the response and shown on screen, clearly labelled
  "sms"             the code is never returned; plug an SMS provider into
                    _send_sms() before using this mode

LASTMILE_REQUIRE_LOGIN=0 turns the check off (local development only).

Officials (Supervisor, CDPO/BCA, DCDA/DPA, State) log in the same way with
their mobile number. Each login carries an area (sector, project, district or
the whole state) and every supply screen is limited to that area. Only an
official whose area covers it can register a worker phone or another official.
LASTMILE_OFFICIAL_LOGIN=required makes the supply screens refuse visitors who
are not logged in (default "optional": open view, limited once logged in).
"""

import hashlib
import os
import re
import secrets
import threading
from datetime import datetime, timedelta
from typing import Optional

from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

from routers import field_app

router = APIRouter()

REQUIRED = os.environ.get("LASTMILE_REQUIRE_LOGIN", "1") != "0"
OTP_MODE = os.environ.get("LASTMILE_OTP_MODE", "demo")
OTP_TTL = timedelta(minutes=5)
OTP_MAX_ATTEMPTS = 5
OTP_PER_WINDOW, OTP_WINDOW = 3, timedelta(minutes=10)
SESSION_TTL = timedelta(days=30)
OFFICIAL_SESSION_TTL = timedelta(hours=12)
OFFICIAL_LOGIN = os.environ.get("LASTMILE_OFFICIAL_LOGIN", "optional")

# Role -> which parts of the area must be given, and the order of seniority.
OFFICIAL_ROLES = {
    "SUPERVISOR": {"label": "Sector Supervisor", "needs": ("district", "project", "sector"), "rank": 1},
    "BCA": {"label": "CDPO / BCA (ICDS Project)", "needs": ("district", "project"), "rank": 2},
    "DPA": {"label": "District Project Assistant", "needs": ("district",), "rank": 3},
    "DCDA": {"label": "DCDA (District)", "needs": ("district",), "rank": 3},
    "STATE": {"label": "State IT Team / Department", "needs": (), "rank": 4},
}

_lock = threading.Lock()


def _h(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def _now():
    return datetime.now(field_app.IST)


def _conn():
    conn = field_app._conn()
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS workers (awc_id TEXT PRIMARY KEY, name TEXT, phone TEXT NOT NULL, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS otps (
            id INTEGER PRIMARY KEY AUTOINCREMENT, awc_id TEXT NOT NULL, code_hash TEXT NOT NULL,
            created_at TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS sessions (
            token_hash TEXT PRIMARY KEY, awc_id TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS officials (
            phone TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, district TEXT, project TEXT, sector TEXT,
            is_demo INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS official_otps (
            id INTEGER PRIMARY KEY AUTOINCREMENT, phone TEXT NOT NULL, code_hash TEXT NOT NULL,
            created_at TEXT NOT NULL, expires_at TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS official_sessions (
            token_hash TEXT PRIMARY KEY, phone TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
    """)
    return conn


def _mask(phone):
    return f"******{phone[-4:]}" if phone else None


def _send_sms(phone: str, text: str) -> None:
    """Connect an SMS provider here (e.g. a DLT-registered template) for OTP_MODE = 'sms'."""
    raise HTTPException(status_code=503, detail="SMS delivery is not configured on this server")


# ---------------------------------------------------------------- dependency used by worker endpoints

def require_worker(awc_id: str, authorization: Optional[str]) -> None:
    """Allow the request only with a valid session for this AWC."""
    if not REQUIRED:
        return
    token = (authorization or "").removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=401, detail="Please log in to your centre")
    with _conn() as conn:
        row = conn.execute("SELECT awc_id, expires_at FROM sessions WHERE token_hash = ?", (_h(token),)).fetchone()
    if not row or row["expires_at"] < _now().isoformat():
        raise HTTPException(status_code=401, detail="Your login has expired. Please log in again.")
    if row["awc_id"] != str(awc_id).strip():
        raise HTTPException(status_code=403, detail="This login is for a different centre")


# ---------------------------------------------------------------- officials: register the worker's phone

class Worker(BaseModel):
    awc_id: str
    phone: str
    name: Optional[str] = Field(default=None, max_length=60)


@router.put("/workers")
def set_worker(body: Worker, authorization: Optional[str] = Header(default=None)):
    awc = field_app._awc(body.awc_id)
    from routers import supply_chain
    require_official_over(supply_chain.awc_area(awc["awc_id"]), authorization, min_rank=1)
    phone = re.sub(r"\D", "", body.phone)[-10:]
    if not re.fullmatch(r"[6-9]\d{9}", phone):
        raise HTTPException(status_code=400, detail="Enter a 10-digit Indian mobile number")
    with _lock, _conn() as conn:
        conn.execute("INSERT INTO workers (awc_id, name, phone, updated_at) VALUES (?, ?, ?, ?) "
                     "ON CONFLICT(awc_id) DO UPDATE SET name = excluded.name, phone = excluded.phone, updated_at = excluded.updated_at",
                     (awc["awc_id"], body.name, phone, _now().isoformat(timespec="seconds")))
        # A new number logs out existing sessions for the centre.
        conn.execute("DELETE FROM sessions WHERE awc_id = ?", (awc["awc_id"],))
    return {"awc_id": awc["awc_id"], "name": body.name, "phone": _mask(phone)}


@router.get("/workers")
def list_workers(authorization: Optional[str] = Header(default=None)):
    require_official_over({}, authorization, min_rank=1, any_area=True)
    with _conn() as conn:
        rows = conn.execute("SELECT awc_id, name, phone FROM workers ORDER BY awc_id").fetchall()
    return {"workers": [{"awc_id": r["awc_id"], "name": r["name"], "phone": _mask(r["phone"])} for r in rows],
            "otp_mode": OTP_MODE, "login_required": REQUIRED}


# ---------------------------------------------------------------- worker login

class OtpRequest(BaseModel):
    awc_id: str


@router.post("/request-otp")
def request_otp(body: OtpRequest):
    awc = field_app._awc(body.awc_id)
    with _conn() as conn:
        w = conn.execute("SELECT * FROM workers WHERE awc_id = ?", (awc["awc_id"],)).fetchone()
        recent = conn.execute("SELECT COUNT(*) AS n FROM otps WHERE awc_id = ? AND created_at > ?",
                              (awc["awc_id"], (_now() - OTP_WINDOW).isoformat())).fetchone()["n"]
    if not w:
        raise HTTPException(status_code=400, detail="No worker phone is registered for this centre. Ask your supervisor to add it.")
    if recent >= OTP_PER_WINDOW:
        raise HTTPException(status_code=429, detail="Too many codes requested. Please wait 10 minutes.")
    code = f"{secrets.randbelow(1_000_000):06d}"
    with _lock, _conn() as conn:
        conn.execute("UPDATE otps SET used = 1 WHERE awc_id = ? AND used = 0", (awc["awc_id"],))
        conn.execute("INSERT INTO otps (awc_id, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?)",
                     (awc["awc_id"], _h(f"{awc['awc_id']}:{code}"), _now().isoformat(), (_now() + OTP_TTL).isoformat()))
    out = {"sent_to": _mask(w["phone"]), "expires_in_minutes": int(OTP_TTL.total_seconds() // 60), "mode": OTP_MODE,
           "awc_name": awc["awc_name"]}
    if OTP_MODE == "sms":
        _send_sms(w["phone"], f"LastMile AI login code: {code}. Valid for 5 minutes. Do not share it.")
    else:
        out["demo_code"] = code
    return out


class OtpVerify(BaseModel):
    awc_id: str
    code: str = Field(pattern=r"^\d{6}$")


@router.post("/verify-otp")
def verify_otp(body: OtpVerify):
    awc = field_app._awc(body.awc_id)
    # Errors are raised only after the block, so a wrong attempt is committed
    # (raising inside the connection context would roll the counter back).
    error = None
    with _lock, _conn() as conn:
        otp = conn.execute("SELECT * FROM otps WHERE awc_id = ? AND used = 0 ORDER BY id DESC LIMIT 1", (awc["awc_id"],)).fetchone()
        if not otp or otp["expires_at"] < _now().isoformat():
            error = (400, "The code has expired. Request a new one.")
        elif otp["attempts"] >= OTP_MAX_ATTEMPTS:
            error = (429, "Too many wrong attempts. Request a new code.")
        elif not secrets.compare_digest(otp["code_hash"], _h(f"{awc['awc_id']}:{body.code}")):
            conn.execute("UPDATE otps SET attempts = attempts + 1 WHERE id = ?", (otp["id"],))
            left = OTP_MAX_ATTEMPTS - otp["attempts"] - 1
            error = (400, f"Wrong code. {left} attempt{'s' if left != 1 else ''} left.")
    if error:
        raise HTTPException(status_code=error[0], detail=error[1])
    with _lock, _conn() as conn:
        conn.execute("UPDATE otps SET used = 1 WHERE id = ?", (otp["id"],))
        token = secrets.token_urlsafe(32)
        conn.execute("INSERT INTO sessions (token_hash, awc_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                     (_h(token), awc["awc_id"], _now().isoformat(), (_now() + SESSION_TTL).isoformat()))
    return {"token": token, "awc_id": awc["awc_id"], "expires_in_days": SESSION_TTL.days}


@router.post("/logout")
def logout(authorization: Optional[str] = Header(default=None)):
    token = (authorization or "").removeprefix("Bearer ").strip()
    if token:
        with _lock, _conn() as conn:
            conn.execute("DELETE FROM sessions WHERE token_hash = ?", (_h(token),))
            conn.execute("DELETE FROM official_sessions WHERE token_hash = ?", (_h(token),))
    return {"status": "logged_out"}


# ================================================================ officials

def _phone(v: str) -> str:
    phone = re.sub(r"\D", "", v or "")[-10:]
    if not re.fullmatch(r"[6-9]\d{9}", phone):
        raise HTTPException(status_code=400, detail="Enter a 10-digit Indian mobile number")
    return phone


def _scope_label(o: dict) -> str:
    if o["role"] == "STATE":
        return "Andhra Pradesh (whole state)"
    parts = [o.get("sector") and f"{o['sector']} sector", o.get("project") and f"{o['project']} project", o.get("district") and f"{o['district']} district"]
    return ", ".join(p for p in parts if p)


def _profile(row) -> dict:
    o = dict(row)
    o["role_label"] = OFFICIAL_ROLES[o["role"]]["label"]
    o["scope_label"] = _scope_label(o)
    o["phone_masked"] = _mask(o.pop("phone"))
    o["is_demo"] = bool(o.get("is_demo"))
    o.pop("updated_at", None)
    return o


def official_from_header(authorization: Optional[str]) -> Optional[dict]:
    """The logged-in official for this request, or None (no token, a worker token, or an expired login)."""
    token = (authorization or "").removeprefix("Bearer ").strip()
    if not token:
        if OFFICIAL_LOGIN == "required":
            raise HTTPException(status_code=401, detail="Please log in as an official")
        return None
    with _conn() as conn:
        row = conn.execute("""SELECT o.* FROM official_sessions s JOIN officials o ON o.phone = s.phone
                              WHERE s.token_hash = ? AND s.expires_at > ?""", (_h(token), _now().isoformat())).fetchone()
    if not row and OFFICIAL_LOGIN == "required":
        raise HTTPException(status_code=401, detail="Your login has expired. Please log in again.")
    return _profile(row) if row else None


def _covers(o: dict, area: dict) -> bool:
    """Does this official's area include the given area?"""
    for k in ("district", "project", "sector"):
        if o.get(k) and str(area.get(k) or "").lower() != o[k].lower():
            return False
    return True


def require_official_over(area: dict, authorization: Optional[str], min_rank: int = 1, any_area: bool = False) -> Optional[dict]:
    """For actions that change who can log in: an official of at least min_rank whose area covers `area`."""
    if not REQUIRED:
        return official_from_header(authorization) if authorization else None
    o = official_from_header(authorization)
    if not o:
        raise HTTPException(status_code=401, detail="An official must log in to do this")
    if OFFICIAL_ROLES[o["role"]]["rank"] < min_rank or (not any_area and not _covers(o, area)):
        raise HTTPException(status_code=403, detail=f"Your login covers {o['scope_label']} only")
    return o


class Official(BaseModel):
    phone: str
    name: str = Field(min_length=2, max_length=60)
    role: str
    district: Optional[str] = None
    project: Optional[str] = None
    sector: Optional[str] = None


def _upsert_official(conn, body: Official, is_demo: bool = False) -> dict:
    role = body.role.strip().upper()
    if role not in OFFICIAL_ROLES:
        raise HTTPException(status_code=400, detail=f"role must be one of {list(OFFICIAL_ROLES)}")
    area = {k: (getattr(body, k) or "").strip() or None for k in ("district", "project", "sector")}
    missing = [k for k in OFFICIAL_ROLES[role]["needs"] if not area[k]]
    if missing:
        raise HTTPException(status_code=400, detail=f"A {OFFICIAL_ROLES[role]['label']} needs: {', '.join(missing)}")
    for k in ("district", "project", "sector"):
        if k not in OFFICIAL_ROLES[role]["needs"]:
            area[k] = None
    phone = _phone(body.phone)
    conn.execute("""INSERT INTO officials (phone, name, role, district, project, sector, is_demo, updated_at) VALUES (?,?,?,?,?,?,?,?)
                    ON CONFLICT(phone) DO UPDATE SET name=excluded.name, role=excluded.role, district=excluded.district,
                    project=excluded.project, sector=excluded.sector, is_demo=excluded.is_demo, updated_at=excluded.updated_at""",
                 (phone, body.name.strip(), role, area["district"], area["project"], area["sector"], int(is_demo), _now().isoformat(timespec="seconds")))
    conn.execute("DELETE FROM official_sessions WHERE phone = ?", (phone,))
    return {"phone": phone, "name": body.name.strip(), "role": role, **area, "is_demo": int(is_demo)}


@router.put("/officials")
def set_official(body: Official, authorization: Optional[str] = Header(default=None)):
    """Register or update an official. Only a more senior official whose area covers the new one can do this."""
    role = body.role.strip().upper()
    rank = OFFICIAL_ROLES.get(role, {"rank": 1})["rank"]
    me = require_official_over({"district": body.district, "project": body.project, "sector": body.sector},
                               authorization, min_rank=min(rank + 1, 4))
    if me and OFFICIAL_ROLES[me["role"]]["rank"] <= rank and me["role"] != "STATE":
        raise HTTPException(status_code=403, detail="You can only add officials junior to you")
    with _lock, _conn() as conn:
        o = _upsert_official(conn, body)
    return _profile(o)


@router.get("/officials")
def list_officials(authorization: Optional[str] = Header(default=None)):
    me = require_official_over({}, authorization, min_rank=2, any_area=True)
    with _conn() as conn:
        rows = [dict(r) for r in conn.execute("SELECT * FROM officials ORDER BY role, district, project, sector, name").fetchall()]
    if me:
        rows = [r for r in rows if _covers(me, r)]
    return {"officials": [_profile(r) for r in rows], "roles": {k: v["label"] for k, v in OFFICIAL_ROLES.items()}}


def ensure_state_official() -> Optional[dict]:
    """Register the first State login from LASTMILE_STATE_OFFICIAL_PHONE (and LASTMILE_STATE_OFFICIAL_NAME).
    That official then adds district, project and sector officials with PUT /officials.
    Logins left by earlier demo versions are removed."""
    with _lock, _conn() as conn:
        conn.execute("DELETE FROM official_sessions WHERE phone IN (SELECT phone FROM officials WHERE is_demo = 1)")
        conn.execute("DELETE FROM officials WHERE is_demo = 1")
        phone = os.environ.get("LASTMILE_STATE_OFFICIAL_PHONE", "").strip()
        if not phone:
            return None
        name = os.environ.get("LASTMILE_STATE_OFFICIAL_NAME", "").strip() or "State IT Team"
        return _upsert_official(conn, Official(phone=phone, name=name, role="STATE"))


class OfficialOtpRequest(BaseModel):
    phone: str


@router.post("/official/request-otp")
def official_request_otp(body: OfficialOtpRequest):
    phone = _phone(body.phone)
    with _conn() as conn:
        o = conn.execute("SELECT * FROM officials WHERE phone = ?", (phone,)).fetchone()
        recent = conn.execute("SELECT COUNT(*) AS n FROM official_otps WHERE phone = ? AND created_at > ?",
                              (phone, (_now() - OTP_WINDOW).isoformat())).fetchone()["n"]
    if not o:
        raise HTTPException(status_code=400, detail="This number is not registered as an official. Ask your senior officer to add it.")
    if recent >= OTP_PER_WINDOW:
        raise HTTPException(status_code=429, detail="Too many codes requested. Please wait 10 minutes.")
    code = f"{secrets.randbelow(1_000_000):06d}"
    with _lock, _conn() as conn:
        conn.execute("UPDATE official_otps SET used = 1 WHERE phone = ? AND used = 0", (phone,))
        conn.execute("INSERT INTO official_otps (phone, code_hash, created_at, expires_at) VALUES (?, ?, ?, ?)",
                     (phone, _h(f"official:{phone}:{code}"), _now().isoformat(), (_now() + OTP_TTL).isoformat()))
    out = {"sent_to": _mask(phone), "expires_in_minutes": int(OTP_TTL.total_seconds() // 60), "mode": OTP_MODE, "name": o["name"]}
    if OTP_MODE == "sms":
        _send_sms(phone, f"LastMile AI official login code: {code}. Valid for 5 minutes. Do not share it.")
    else:
        out["demo_code"] = code
    return out


class OfficialOtpVerify(BaseModel):
    phone: str
    code: str = Field(pattern=r"^\d{6}$")


@router.post("/official/verify-otp")
def official_verify_otp(body: OfficialOtpVerify):
    phone = _phone(body.phone)
    error = None
    with _lock, _conn() as conn:
        otp = conn.execute("SELECT * FROM official_otps WHERE phone = ? AND used = 0 ORDER BY id DESC LIMIT 1", (phone,)).fetchone()
        if not otp or otp["expires_at"] < _now().isoformat():
            error = (400, "The code has expired. Request a new one.")
        elif otp["attempts"] >= OTP_MAX_ATTEMPTS:
            error = (429, "Too many wrong attempts. Request a new code.")
        elif not secrets.compare_digest(otp["code_hash"], _h(f"official:{phone}:{body.code}")):
            conn.execute("UPDATE official_otps SET attempts = attempts + 1 WHERE id = ?", (otp["id"],))
            left = OTP_MAX_ATTEMPTS - otp["attempts"] - 1
            error = (400, f"Wrong code. {left} attempt{'s' if left != 1 else ''} left.")
    if error:
        raise HTTPException(status_code=error[0], detail=error[1])
    with _lock, _conn() as conn:
        conn.execute("UPDATE official_otps SET used = 1 WHERE id = ?", (otp["id"],))
        token = secrets.token_urlsafe(32)
        conn.execute("INSERT INTO official_sessions (token_hash, phone, created_at, expires_at) VALUES (?, ?, ?, ?)",
                     (_h(token), phone, _now().isoformat(), (_now() + OFFICIAL_SESSION_TTL).isoformat()))
        o = conn.execute("SELECT * FROM officials WHERE phone = ?", (phone,)).fetchone()
    return {"token": token, "official": _profile(o), "expires_in_hours": int(OFFICIAL_SESSION_TTL.total_seconds() // 3600)}


@router.get("/official/me")
def official_me(authorization: Optional[str] = Header(default=None)):
    o = official_from_header(authorization)
    if not o:
        raise HTTPException(status_code=401, detail="Not logged in")
    return o
