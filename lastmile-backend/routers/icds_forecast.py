"""
routers/icds_forecast.py — Next month's egg and BS-kit indent, from the department's inventory logs
==================================================================================================
For any level (state -> district -> project -> sector -> AWC), the indent of the last
three months, next month's forecast (planning_data.FORECAST_WEIGHTS: 50% latest month,
30% the one before, 20% the one before that), and how much of last month's indent
the AWCs confirmed receiving. Risk bands by that share: below 70% Critical, below 85%
High, below 95% Medium, otherwise Low. Built on routers/planning_data.py.
"""

import pandas as pd
from fastapi import APIRouter, HTTPException, Query

from routers import planning_data as pdata

router = APIRouter()

CHILD = [("District", "District", None), ("ProjectName", "Project", None),
         ("SectorID", "Sector", "Sector"), ("AWCID", "AWC", "AWCName")]
RISK_ORDER = ["Critical", "High", "Medium", "Low"]


def _child(district, project, sector_id):
    return CHILD[3] if sector_id else CHILD[2] if project else CHILD[1] if district else CHILD[0]


def _table(d: pd.DataFrame, by: list, ms: list) -> pd.DataFrame:
    """One row per group: indent per month, forecast, and last month's dispatch and receipt."""
    hist = d.groupby(by + ["month"])["indent"].sum().unstack("month").reindex(columns=ms, fill_value=0).fillna(0)
    last = d[d["month"] == ms[-1]].groupby(by)[["indent", "dispatched", "received", "unconfirmed"]].sum()
    t = hist.copy()
    t["forecast"] = pdata.forecast(hist, ms)
    t = t.join(last.add_prefix("last_"), how="left").fillna(0)
    t["fulfilment_pct"] = (100 * t["last_received"] / t["last_indent"].where(t["last_indent"] > 0)).round(1)
    prev = hist[ms[-2]] if len(ms) > 1 else hist[ms[-1]]
    t["trend_pct"] = (100 * (hist[ms[-1]] - prev) / prev.where(prev > 0)).round(1)
    return t


@router.get("/forecast")
def forecast(district: str | None = Query(None), project: str | None = Query(None),
             sector_id: str | None = Query(None), commodity: str | None = Query(None),
             risk_level: str | None = Query(None, description="Critical, High, Medium or Low")):
    """Forecast for each district, project, sector or AWC one level below the selection."""
    d = pdata.filtered(district, project, sector_id, commodity)
    ms = pdata.months()
    by, level, name_col = _child(district, project, sector_id)
    base = {"level": level, "months": [pdata.month_label(m) for m in ms],
            "next_month": pdata.month_label(ms[-1] + 1) if ms else None, "rows": []}
    if d.empty or not ms:
        return base
    t = _table(d, [by, "commodity"], ms)
    awcs = d.groupby([by, "commodity"])["AWCID"].nunique()
    names = d.groupby(by)[name_col].first() if name_col else None
    rows = []
    for (uid, c), r in t.iterrows():
        pct = None if pd.isna(r["fulfilment_pct"]) else float(r["fulfilment_pct"])
        rows.append({
            "id": uid, "name": names[uid] if names is not None else uid, "commodity": c, "unit": pdata.UNITS[c],
            "awcs": int(awcs.get((uid, c), 0)),
            "history": [round(float(r[m])) for m in ms], "forecast": round(float(r["forecast"])),
            "trend_pct": None if pd.isna(r["trend_pct"]) else float(r["trend_pct"]),
            "last_indent": round(float(r["last_indent"])), "last_dispatched": round(float(r["last_dispatched"])),
            "last_received": round(float(r["last_received"])),
            "shortfall": round(max(0.0, float(r["last_indent"] - r["last_received"]))),
            "unconfirmed": int(r["last_unconfirmed"]), "fulfilment_pct": pct, "risk_level": pdata.risk_level(pct),
        })
    if risk_level:
        rows = [r for r in rows if r["risk_level"] == risk_level]
    rows.sort(key=lambda r: (r["fulfilment_pct"] if r["fulfilment_pct"] is not None else 101, -r["shortfall"]))
    return {**base, "rows": rows}


@router.get("/forecast/summary")
def forecast_summary(district: str | None = Query(None), project: str | None = Query(None),
                     sector_id: str | None = Query(None), commodity: str | None = Query(None)):
    """Totals per commodity for the selection, and how many AWCs fall in each risk band."""
    d = pdata.filtered(district, project, sector_id, commodity)
    ms = pdata.months()
    base = {"months": [pdata.month_label(m) for m in ms], "next_month": pdata.month_label(ms[-1] + 1) if ms else None,
            "awcs": int(d["AWCID"].nunique()) if len(d) else 0, "commodities": [],
            "risk_bands": {"Critical": "below 70%", "High": "70-85%", "Medium": "85-95%", "Low": "95% and above"}}
    if d.empty or not ms:
        return base
    out = []
    for c, g in d.groupby("commodity"):
        tot = _table(g.assign(_all="all"), ["_all"], ms).iloc[0]
        # Each AWC's band from its own share of last month's indent received.
        per = _table(g, ["AWCID"], ms)
        bands = pd.cut(per["fulfilment_pct"], [-1, 70, 85, 95, float("inf")], right=False, labels=RISK_ORDER).astype(object)
        counts = bands.fillna("No indent").value_counts()
        missing = base["awcs"] - len(per)  # AWCs in the area with no record for this commodity
        by_risk = {k: int(counts.get(k, 0)) for k in RISK_ORDER + ["No indent"]}
        by_risk["No indent"] += missing
        pct = None if pd.isna(tot["fulfilment_pct"]) else float(tot["fulfilment_pct"])
        out.append({
            "commodity": c, "unit": pdata.UNITS[c],
            "history": [{"month": pdata.month_label(m), "indent": round(float(tot[m]))} for m in ms],
            "forecast": round(float(tot["forecast"])),
            "last_indent": round(float(tot["last_indent"])), "last_dispatched": round(float(tot["last_dispatched"])),
            "last_received": round(float(tot["last_received"])), "unconfirmed": int(tot["last_unconfirmed"]),
            "fulfilment_pct": pct, "awcs_by_risk": by_risk,
        })
    return {**base, "commodities": out}


@router.get("/forecast/awc/{awc_id}")
def forecast_awc(awc_id: str):
    """One AWC: each supply line's monthly indent, dispatch and receipt, and its forecast."""
    d = pdata.monthly()
    d = d[d["AWCID"] == str(awc_id).strip()]
    if d.empty:
        raise HTTPException(status_code=404, detail=f"No egg or BS-kit records for AWC {awc_id}")
    ms = pdata.months()
    first = d.iloc[0]
    lines = []
    for line, g in d.groupby("line"):
        by_m = g.groupby("month")[["indent", "dispatched", "received", "unconfirmed"]].sum()
        hist = by_m["indent"].reindex(ms, fill_value=0)
        lines.append({
            "line": line, "commodity": g["commodity"].iloc[0], "unit": pdata.UNITS[g["commodity"].iloc[0]],
            "supplier": g.sort_values("month")["SupplierName"].iloc[-1],
            "months": [{"month": pdata.month_label(m), "indent": round(float(by_m.loc[m, "indent"])) if m in by_m.index else 0,
                        "dispatched": round(float(by_m.loc[m, "dispatched"])) if m in by_m.index else 0,
                        "received": round(float(by_m.loc[m, "received"])) if m in by_m.index else 0,
                        "unconfirmed": int(by_m.loc[m, "unconfirmed"]) if m in by_m.index else 0} for m in ms],
            "forecast": round(float(pdata.forecast(hist.to_frame().T, ms).iloc[0])),
        })
    return {"awc_id": first["AWCID"], "awc_name": first["AWCName"], "sector": first["Sector"],
            "project": first["ProjectName"], "district": first["District"],
            "next_month": pdata.month_label(ms[-1] + 1), "lines": lines}
