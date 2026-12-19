"""
routers/suppliers.py — Supplier risk, from the department's egg and BS-kit dispatch records
==========================================================================================
Every supplier in the movement file (data/supply_movements.csv.gz, one row per dispatch
to an AWC, see db/official_data.py) is scored on:

    delivery_accuracy   % of dispatches received in full at the AWC
    quantity_variance   (received - dispatched) / dispatched, %
    on_time_rate        % of dispatches received by the expected time (dispatch + 72 h, an
                        assumption until the department confirms its norm)
    unconfirmed_rate    % of dispatches with no receipt recorded

Risk score = 0.40 x accuracy gap (to 95%) + 0.35 x quantity gap (25% short = full)
           + 0.25 x lateness gap (to 90%). Critical above 0.6, High above 0.4, Medium above 0.2.
"""

import os
from functools import lru_cache

import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException

from db import engine as db_engine
from routers import supply_chain

router = APIRouter()

ACCURACY_TARGET, ONTIME_TARGET, VARIANCE_FULL = 95.0, 90.0, 25.0


def _level(score: float) -> str:
    return "Critical" if score > 0.6 else "High" if score > 0.4 else "Medium" if score > 0.2 else "Low"


@lru_cache(maxsize=2)
def _load(_key) -> pd.DataFrame:
    path = supply_chain.movements_path()
    if not os.path.exists(path):
        return pd.DataFrame()
    d = pd.read_csv(path, dtype=str, usecols=["MovementID", "Commodity", "SourceID", "SourceName", "AWCID", "Quantity",
                                              "DispatchTime", "ExpectedDelivery", "AWCReceivedTime", "ReceivedQty"]).fillna("")
    d["qty"] = pd.to_numeric(d["Quantity"], errors="coerce").fillna(0)
    d["got"] = pd.to_numeric(d["ReceivedQty"], errors="coerce")
    d["dispatch"] = pd.to_datetime(d["DispatchTime"], errors="coerce")
    d["expected"] = pd.to_datetime(d["ExpectedDelivery"], errors="coerce")
    d["received_at"] = pd.to_datetime(d["AWCReceivedTime"], errors="coerce")
    d["confirmed"] = d["received_at"].notna()
    d["in_full"] = d["confirmed"] & (d["got"] >= d["qty"])
    d["short"] = d["confirmed"] & (d["got"] < d["qty"])
    d["on_time"] = d["confirmed"] & (d["received_at"] <= d["expected"])
    d["days"] = (d["received_at"] - d["dispatch"]).dt.total_seconds() / 86400
    d["month"] = d["dispatch"].dt.to_period("M")
    awc = pd.DataFrame(db_engine.query("SELECT AWCID, District FROM awc_master"))
    return d.merge(awc.drop_duplicates("AWCID"), on="AWCID", how="left").fillna({"District": ""})


def _data() -> pd.DataFrame:
    p = supply_chain.movements_path()
    st = os.stat(p) if os.path.exists(p) else None
    return _load((p, st.st_mtime if st else None, db_engine._db_version))


def _score(g: pd.DataFrame) -> dict:
    n = len(g)
    sent = float(g["qty"].sum())
    got = float(g.loc[g["confirmed"], "got"].fillna(0).sum())
    acc = float(100 * g["in_full"].sum() / n) if n else 0.0
    ontime = float(100 * g["on_time"].sum() / n) if n else 0.0
    var = 100 * (got - sent) / sent if sent else 0.0
    score = (0.40 * max(0.0, (ACCURACY_TARGET - acc) / ACCURACY_TARGET)
             + 0.35 * min(1.0, abs(min(var, 0.0)) / VARIANCE_FULL)
             + 0.25 * max(0.0, (ONTIME_TARGET - ontime) / ONTIME_TARGET))
    return {"delivery_accuracy": round(acc, 1), "quantity_variance": round(var, 1), "on_time_rate": round(ontime, 1),
            "unconfirmed_rate": round(float(100 * (~g["confirmed"]).sum() / n), 1) if n else 0.0,
            "risk_score": round(float(score), 3), "risk_level": _level(score), "total_deliveries": n,
            "short_deliveries": int(g["short"].sum()), "unconfirmed": int((~g["confirmed"]).sum()),
            "median_days_to_receipt": None if g["days"].isna().all() else round(float(g["days"].median()), 1)}


@lru_cache(maxsize=2)
def _suppliers(_key) -> list[dict]:
    d = _data()
    out = []
    for sid, g in d.groupby("SourceID"):
        s = _score(g)
        issues = g[~g["in_full"]]
        main_district = g["District"].value_counts().index[0] if g["District"].ne("").any() else ""
        out.append({
            "supplier_id": sid, "supplier_name": g["SourceName"].mode().iloc[0],
            "districts_covered": int(g.loc[g["District"] != "", "District"].nunique()),
            "main_district": main_district,
            "supply_types": sorted(g["Commodity"].unique().tolist()),
            **s,
            "last_incident_date": None if issues.empty else issues["dispatch"].max().strftime("%Y-%m-%d"),
        })
    out.sort(key=lambda s: -s["risk_score"])
    return out


def suppliers() -> list[dict]:
    return _suppliers(_data_key())


def _data_key():
    p = supply_chain.movements_path()
    st = os.stat(p) if os.path.exists(p) else None
    return (p, st.st_mtime if st else None, db_engine._db_version)


def _alert(s: dict) -> dict:
    """The supplier's biggest problem, in plain words."""
    gaps = {
        "Quantity Shortfall": min(1.0, abs(min(s["quantity_variance"], 0.0)) / VARIANCE_FULL),
        "Delivery Delay": max(0.0, (ONTIME_TARGET - s["on_time_rate"]) / ONTIME_TARGET),
        "Receipt Not Confirmed": s["unconfirmed_rate"] / 100,
    }
    kind = max(gaps, key=gaps.get)
    if kind == "Quantity Shortfall":
        text = f"{s['short_deliveries']:,} dispatches received short of the dispatched quantity"
    elif kind == "Delivery Delay":
        text = (f"Only {s['on_time_rate']}% of dispatches received within the delivery window"
                + (f"; median {s['median_days_to_receipt']:g} days to receipt" if s["median_days_to_receipt"] is not None else ""))
    else:
        text = f"{s['unconfirmed']:,} dispatches ({s['unconfirmed_rate']}%) have no receipt at the AWC"
    return {"supplier_id": s["supplier_id"], "supplier_name": s["supplier_name"], "alert_type": kind,
            "severity": s["risk_level"], "description": text, "district": s["main_district"],
            "supply_type": ", ".join(s["supply_types"]), "last_delivery_variance": s["quantity_variance"],
            "created_date": s["last_incident_date"], "status": "Action Required" if s["risk_level"] == "Critical" else "Open"}


@router.get("/supplier-risk-data")
def get_supplier_risk_data():
    """Every egg and BS-kit supplier in the department's records, highest risk first."""
    return suppliers()


@router.get("/supplier-alerts")
def get_supplier_alerts():
    """One alert per High or Critical supplier: its biggest problem."""
    return [_alert(s) for s in suppliers() if s["risk_level"] in ("Critical", "High")]


@router.get("/supplier-performance")
def get_supplier_performance():
    """Averages across suppliers and how many fall in each band."""
    s = suppliers()
    if not s:
        return {"total_suppliers": 0}
    acc = [x["delivery_accuracy"] for x in s]
    return {
        "total_suppliers": len(s),
        "avg_delivery_accuracy": round(float(np.mean(acc)), 1),
        "avg_on_time_rate": round(float(np.mean([x["on_time_rate"] for x in s])), 1),
        "high_risk_count": int(sum(x["risk_level"] in ("Critical", "High") for x in s)),
        "performance_distribution": {
            "excellent": int(sum(a >= 95 for a in acc)), "good": int(sum(90 <= a < 95 for a in acc)),
            "fair": int(sum(80 <= a < 90 for a in acc)), "poor": int(sum(a < 80 for a in acc))},
    }


@router.get("/supplier-trends")
def get_supplier_trends():
    """By dispatch month, all suppliers together."""
    d = _data()
    out = []
    for m, g in d.groupby("month"):
        sent = float(g["qty"].sum())
        got = float(g.loc[g["confirmed"], "got"].fillna(0).sum())
        out.append({"month": m.strftime("%b %Y"), "avg_accuracy": round(float(100 * g["in_full"].mean()), 1),
                    "quantity_compliance": round(100 * got / sent, 1) if sent else None,
                    "on_time": round(float(100 * g["on_time"].mean()), 1), "total_suppliers": int(g["SourceID"].nunique()),
                    "dispatches": len(g)})
    return out


@router.get("/supplier-analysis/{supplier_id}")
def get_supplier_analysis(supplier_id: str):
    """One supplier: scores, districts, latest dispatches and what to follow up."""
    s = next((x for x in suppliers() if x["supplier_id"] == supplier_id), None)
    if not s:
        raise HTTPException(status_code=404, detail=f"Supplier {supplier_id} not found")
    g = _data()
    g = g[g["SourceID"] == supplier_id]
    by_district = [{"district": dist, **{k: v for k, v in _score(x).items() if k in (
        "delivery_accuracy", "quantity_variance", "on_time_rate", "total_deliveries", "unconfirmed")}}
                   for dist, x in g.groupby("District") if dist]
    by_district.sort(key=lambda r: r["delivery_accuracy"])
    recent = g.sort_values("dispatch", ascending=False).head(10)
    recs = []
    if s["unconfirmed_rate"] > 5:
        recs.append(f"Get receipts confirmed for the {s['unconfirmed']:,} dispatches with no receipt (Receipt Confirmation).")
    if s["quantity_variance"] < -5:
        recs.append("Check the short deliveries with the AWCs and deduct unconfirmed quantities (Pay-on-Proof).")
    if s["on_time_rate"] < ONTIME_TARGET:
        recs.append("Agree delivery dates per sector and review vehicles that are late most often (Delay Prediction).")
    return {**s, "by_district": by_district, "improvement_recommendations": recs,
            "recent_deliveries": [{
                "movement_id": r.MovementID, "delivery_date": r.dispatch.strftime("%Y-%m-%d"),
                "awc_id": r.AWCID, "district": r.District, "supply_type": r.Commodity,
                "dispatched": round(float(r.qty)), "received": None if pd.isna(r.got) or not r.confirmed else round(float(r.got)),
                "variance_pct": None if not r.confirmed or not r.qty else round(100 * (float(r.got or 0) - r.qty) / r.qty, 1),
                "on_time": bool(r.on_time)} for r in recent.itertuples()]}
