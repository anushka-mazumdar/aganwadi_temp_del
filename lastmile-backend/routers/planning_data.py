"""
routers/planning_data.py — Monthly indent, dispatch and receipt per AWC, for the planning screens
================================================================================================
One table behind Demand Forecast, Supply Optimization and Inventory & Demand, built
from the department's BS-kit and egg inventory logs (tables commodity_bskit and
commodity_eggs, see db/build.py):

    one row per AWC x supply line x month
    line       "BS Kit", or "E1".."E4" for the four egg phases
    commodity  "BS Kit" or "Eggs"
    month      the log's month (a pandas monthly Period)
    indent, dispatched, received   quantities (received only where a receipt is recorded)
    unconfirmed                    1 when it was dispatched and no receipt is recorded
    plus the AWC's district, project, sector and supplier

Forecast for next month = weighted average of the last three months
(FORECAST_WEIGHTS, latest first). Risk bands by share of indent received.
"""

import os
import sqlite3
from functools import lru_cache

import pandas as pd

from db import engine as db_engine
from db.build import DB_FILE

UNITS = {"Eggs": "eggs", "BS Kit": "kits"}
FORECAST_WEIGHTS = [0.5, 0.3, 0.2]   # latest month first
RISK_BANDS = [(70, "Critical"), (85, "High"), (95, "Medium")]  # fulfilment % below -> level


def key() -> tuple:
    """Changes whenever the database is rebuilt (a new file loaded in the Data Manager)."""
    db_engine.get_db()  # builds the database if it is missing or out of date
    st = os.stat(DB_FILE) if os.path.exists(DB_FILE) else None
    return (db_engine._db_version, st.st_mtime if st else None)


def risk_level(pct) -> str | None:
    if pct is None or pd.isna(pct):
        return None
    for limit, level in RISK_BANDS:
        if pct < limit:
            return level
    return "Low"


def month_label(m) -> str:
    return pd.Period(m, freq="M").strftime("%b %Y")


def _period(month_year: pd.Series) -> pd.Series:
    """'82025' / '102025' -> Period('2025-08')."""
    s = month_year.astype(str).str.strip()
    return pd.PeriodIndex.from_fields(year=s.str[-4:].astype(int), month=s.str[:-4].astype(int), freq="M")


@lru_cache(maxsize=2)
def _monthly(_key: tuple) -> pd.DataFrame:
    with sqlite3.connect(DB_FILE) as conn:
        kit = pd.read_sql("""
            SELECT AWCID, 'BS Kit' AS line, MonthYear, IndentQty AS indent, DispatchQty AS dispatched,
                   ReceivedQty AS received, delivery_status, SupplierID, SupplierName FROM commodity_bskit""", conn)
        egg = pd.read_sql("""
            SELECT AWCID, 'E' || COALESCE(Phase, '1') AS line, MonthYear, AllocationQty AS indent, DispatchQty AS dispatched,
                   ReceivedQty AS received, delivery_status, SupplierID, SupplierName FROM commodity_eggs""", conn)
        awc = pd.read_sql("""
            SELECT AWCID, AWCName, District, ProjectName, SectorID, Sector FROM awc_master""", conn)
    d = pd.concat([kit, egg], ignore_index=True)
    d["commodity"] = d["line"].where(d["line"] == "BS Kit", "Eggs")
    d["month"] = _period(d["MonthYear"])
    for c in ("indent", "dispatched", "received"):
        d[c] = pd.to_numeric(d[c], errors="coerce").fillna(0.0)
    d["unconfirmed"] = (d["delivery_status"] == "UNCONFIRMED").astype(int)
    d.loc[d["unconfirmed"] == 1, "received"] = 0.0
    d["SupplierID"] = d["SupplierID"].fillna("").astype(str).str.strip()
    d["SupplierName"] = d["SupplierName"].fillna("").astype(str).str.strip()
    d = d.merge(awc.drop_duplicates("AWCID"), on="AWCID", how="left")
    for c in ("District", "ProjectName", "SectorID", "Sector", "AWCName"):
        d[c] = d[c].fillna("")
    return d.drop(columns=["MonthYear", "delivery_status"])


def monthly() -> pd.DataFrame:
    return _monthly(key())


def months() -> list:
    d = monthly()
    return sorted(d["month"].unique()) if len(d) else []


def filtered(district: str | None = None, project: str | None = None, sector_id: str | None = None,
             commodity: str | None = None) -> pd.DataFrame:
    d = monthly()
    if district:
        d = d[d["District"] == district]
    if project:
        d = d[d["ProjectName"] == project]
    if sector_id:
        d = d[d["SectorID"] == str(sector_id)]
    if commodity:
        d = d[d["commodity"] == commodity]
    return d


def forecast(history: pd.DataFrame, ms: list) -> pd.Series:
    """Next month from a wide table (one column per month, oldest first)."""
    recent = ms[::-1][:len(FORECAST_WEIGHTS)]
    w = FORECAST_WEIGHTS[:len(recent)]
    return sum(wi * history[m] for wi, m in zip(w, recent)) / sum(w)
