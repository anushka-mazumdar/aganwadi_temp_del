"""
routers/icds_optimization.py — Supplier allocation review, from the department's inventory logs
==============================================================================================
Each sector gets its eggs and BS kits from a supplier (data/supplier_vehicle.csv). Over
the months in the logs, this measures how much of each sector's indent its supplier got
confirmed at the AWCs, and for sectors below FLAG_BELOW % it looks for a supplier of
the same commodity that does markedly better (at least MIN_GAIN points) in the same
project, or failing that the same district. The expected gain is next month's
forecast indent x the difference in fulfilment.

This is a review list for the district officer: the alternative supplier's capacity
and contract terms are not in the data and must be checked before any change.
"""

from functools import lru_cache

import pandas as pd
from fastapi import APIRouter, Query

from routers import planning_data as pdata

router = APIRouter()

FLAG_BELOW = 85.0   # % of indent confirmed received
MIN_GAIN = 10.0     # percentage points better, for an alternative to be suggested
MIN_SECTORS = 3     # an alternative must already serve this many sectors in the area


def _pct(received, indent):
    return (100 * received / indent.where(indent > 0)).fillna(100.0)


def _plan(district: str | None, commodity: str | None) -> pd.DataFrame:
    return _cached_plan(pdata.key(), district, commodity)


@lru_cache(maxsize=32)
def _cached_plan(_key: tuple, district: str | None, commodity: str | None) -> pd.DataFrame:
    d = pdata.filtered(district=district, commodity=commodity)
    ms = pdata.months()
    if d.empty or not ms:
        return pd.DataFrame()
    d = d[d["SupplierID"] != ""]
    # Current supplier of each sector x commodity: the one with most indent in the latest month.
    latest = d[d["month"] == ms[-1]]
    cur = (latest.groupby(["SectorID", "commodity", "SupplierID", "SupplierName"])["indent"].sum()
           .reset_index().sort_values("indent").drop_duplicates(["SectorID", "commodity"], keep="last")
           .drop(columns="indent"))
    # How each supplier did in each sector, over all months.
    perf = d.groupby(["District", "ProjectName", "SectorID", "Sector", "commodity", "SupplierID"])[["indent", "received"]].sum().reset_index()
    sector = perf.merge(cur, on=["SectorID", "commodity", "SupplierID"])
    sector["fulfilment"] = _pct(sector["received"], sector["indent"])

    # Each supplier's record per project and per district.
    def area(level):
        a = perf.groupby([level, "commodity", "SupplierID"]).agg(
            indent=("indent", "sum"), received=("received", "sum"), sectors=("SectorID", "nunique")).reset_index()
        a["fulfilment"] = _pct(a["received"], a["indent"])
        return a[a["sectors"] >= MIN_SECTORS]

    names = d.drop_duplicates("SupplierID").set_index("SupplierID")["SupplierName"]
    by_project, by_district = area("ProjectName"), area("District")

    # Next month's forecast per sector x commodity.
    hist = d.groupby(["SectorID", "commodity", "month"])["indent"].sum().unstack("month").reindex(columns=ms, fill_value=0).fillna(0)
    fc = pdata.forecast(hist, ms).rename("forecast").reset_index()
    sector = sector.merge(fc, on=["SectorID", "commodity"], how="left")

    rows = []
    for r in sector[sector["fulfilment"] < FLAG_BELOW].itertuples():
        best, scope = None, None
        for level, table, label in (("ProjectName", by_project, "same project"), ("District", by_district, "same district")):
            area_key = getattr(r, level)
            c = table[(table[level] == area_key) & (table["commodity"] == r.commodity) & (table["SupplierID"] != r.SupplierID)]
            c = c[c["fulfilment"] >= r.fulfilment + MIN_GAIN]
            if len(c):
                best, scope = c.sort_values(["fulfilment", "sectors"], ascending=False).iloc[0], label
                break
        gain = (best["fulfilment"] - r.fulfilment) / 100 * r.forecast if best is not None else 0.0
        rows.append({
            "district": r.District, "project": r.ProjectName, "sector_id": r.SectorID, "sector": r.Sector,
            "commodity": r.commodity, "unit": pdata.UNITS[r.commodity],
            "current_supplier_id": r.SupplierID, "current_supplier": r.SupplierName,
            "current_fulfilment_pct": round(float(r.fulfilment), 1),
            "indent_to_date": round(float(r.indent)), "received_to_date": round(float(r.received)),
            "forecast_next_month": round(float(r.forecast)),
            "suggested_supplier_id": None if best is None else best["SupplierID"],
            "suggested_supplier": None if best is None else names.get(best["SupplierID"]),
            "suggested_fulfilment_pct": None if best is None else round(float(best["fulfilment"]), 1),
            "suggested_scope": scope,
            "suggested_sectors_served": None if best is None else int(best["sectors"]),
            "expected_gain": round(float(gain)),
            "action": "Review supplier allocation" if best is not None else "Follow up with current supplier",
            "priority": "Critical" if r.fulfilment < 70 else "High",
        })
    return pd.DataFrame(rows).astype(object)


@router.get("/optimization/plan")
def get_optimization_plan(district: str | None = Query(None), commodity: str | None = Query(None),
                          priority: str | None = Query(None), limit: int = Query(500, le=5000)):
    """Sectors whose supplier delivered under FLAG_BELOW % of the indent, with a better supplier where one exists."""
    p = _plan(district, commodity)
    if p.empty:
        return {"rows": [], "total": 0}
    if priority:
        p = p[p["priority"] == priority]
    p = p.sort_values(["expected_gain", "current_fulfilment_pct"], ascending=[False, True])
    return {"rows": p.head(limit).where(p.notna(), None).to_dict("records"), "total": len(p)}


@router.get("/optimization/summary")
def get_optimization_summary(district: str | None = Query(None), commodity: str | None = Query(None)):
    """Counts and totals for the plan, and the suppliers flagged most often."""
    p = _plan(district, commodity)
    ms = pdata.months()
    base = {"months": [pdata.month_label(m) for m in ms], "next_month": pdata.month_label(ms[-1] + 1) if ms else None,
            "flag_below_pct": FLAG_BELOW, "min_gain_points": MIN_GAIN}
    if p.empty:
        return {**base, "sectors_flagged": 0, "critical": 0, "with_alternative": 0, "expected_gain": [], "suppliers": []}
    gains = [{"commodity": c, "unit": pdata.UNITS[c], "expected_gain": round(float(g["expected_gain"].sum())),
              "sectors": len(g)} for c, g in p.groupby("commodity")]
    sup = (p.groupby(["current_supplier_id", "current_supplier"])
           .agg(sectors=("sector_id", "size"), avg_fulfilment=("current_fulfilment_pct", "mean"))
           .reset_index().sort_values("sectors", ascending=False).head(10))
    return {**base,
            "sectors_flagged": len(p),
            "critical": int((p["priority"] == "Critical").sum()),
            "with_alternative": int(p["suggested_supplier_id"].notna().sum()),
            "expected_gain": gains,
            "suppliers": [{"supplier_id": r.current_supplier_id, "supplier": r.current_supplier,
                           "sectors_flagged": int(r.sectors), "avg_fulfilment_pct": round(float(r.avg_fulfilment), 1)}
                          for r in sup.itertuples()]}
