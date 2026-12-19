"""
routers/storage_fit.py — Match supplies to what each AWC can store
===================================================================
NOT ACTIVE on the department's data: it needs an infrastructure survey
(electricity, drinking water, building type, compound wall) per AWC, which is
not in the four department files. Every endpoint answers
{"available": false, "reason": ...} until such a survey is loaded. With it,
it answers two questions:

1. How should supplies be delivered to this AWC?
     - No electricity      -> perishables (milk, eggs) in small, frequent lots
     - Insecure storage    -> no more than two weeks of stock at a time
       (rented / rent-free building without a compound wall)
     - No drinking water   -> hot cooked meal hygiene risk; water needed

2. Which AWCs should get infrastructure funding first?
     Ranked by children served x number of gaps, so an application for
     electrification or water can be backed by a list.

The rules are deliberately simple and explained in every response.
"""

from functools import lru_cache
import threading

import pandas as pd
from fastapi import APIRouter, HTTPException, Query

from db.engine import get_db

router = APIRouter()

GAPS = {
    "no_electricity": "No electricity: no way to keep milk or eggs cool",
    "insecure_storage": "Insecure storage: rented or rent-free building without a compound wall",
    "no_drinking_water": "No drinking water: hot cooked meals cannot be prepared hygienically",
}
PLANS = {
    "STANDARD": {"label": "Standard monthly delivery", "perishables": "As scheduled", "dry_rations": "Monthly"},
    "SMALL_PERISHABLE_LOTS": {"label": "Perishables in weekly lots", "perishables": "Weekly, a week's quantity at a time", "dry_rations": "Monthly"},
    "SHORT_CYCLE": {"label": "Fortnightly deliveries", "perishables": "As scheduled", "dry_rations": "Fortnightly, two weeks' stock at a time"},
    "WEEKLY_ALL": {"label": "Weekly, small lots of everything", "perishables": "Weekly", "dry_rations": "Fortnightly, two weeks' stock at a time"},
}

_lock = threading.RLock()


def _plan(no_elec: bool, insecure: bool) -> str:
    if no_elec and insecure:
        return "WEEKLY_ALL"
    if no_elec:
        return "SMALL_PERISHABLE_LOTS"
    if insecure:
        return "SHORT_CYCLE"
    return "STANDARD"


NO_DATA = ("No department data yet: storage fit needs an infrastructure survey (electricity, drinking water, "
           "building type, compound wall) for each AWC, which the department has not shared.")


def available() -> bool:
    df = _df()
    return bool(df["electricity"].notna().any())


def _df() -> pd.DataFrame:
    with _lock:
        return _df_cached()


@lru_cache(maxsize=1)
def _df_cached() -> pd.DataFrame:
    df = pd.read_sql("""
        SELECT awc_id, awc_name, district, project, block, electricity, drinking_water, toilet,
               build_type, compound_wall, child_6m_3_count, child_3y_6_count, pw_count, lm_count,
               total_beneficiaries
        FROM awc
    """, get_db())
    df["children"] = (df["child_6m_3_count"].fillna(0) + df["child_3y_6_count"].fillna(0)).astype(int)
    df["women"] = (df["pw_count"].fillna(0) + df["lm_count"].fillna(0)).astype(int)
    df["no_electricity"] = df["electricity"] == "NO"
    df["no_drinking_water"] = df["drinking_water"] == "NO"
    df["insecure_storage"] = (df["compound_wall"] == "NO") & (df["build_type"] != "Own")
    df["gap_count"] = df[list(GAPS)].sum(axis=1).astype(int)
    df["delivery_plan"] = [_plan(e, i) for e, i in zip(df["no_electricity"], df["insecure_storage"])]
    # Priority for infrastructure funding: children reached x gaps closed
    df["funding_priority"] = df["children"] * df["gap_count"]
    return df


def _gaps_list(row) -> list[str]:
    return [k for k in GAPS if row[k]]


@router.get("/summary")
def summary():
    df = _df()
    if not available():
        return {"available": False, "reason": NO_DATA, "totals": {}, "delivery_plans": [], "by_district": [], "gaps": GAPS}
    by_district = df.groupby("district").agg(
        awcs=("awc_id", "count"),
        surveyed=("electricity", "count"),
        no_electricity=("no_electricity", "sum"),
        insecure_storage=("insecure_storage", "sum"),
        no_drinking_water=("no_drinking_water", "sum"),
        all_three_gaps=("gap_count", lambda s: int((s == 3).sum())),
        children_at_gap_awcs=("children", lambda s: int(s[df.loc[s.index, "gap_count"] > 0].sum())),
    ).reset_index()
    for k in ("no_electricity", "insecure_storage", "no_drinking_water"):
        by_district[k] = by_district[k].astype(int)
        by_district[f"{k}_pct"] = (by_district[k] / by_district["surveyed"] * 100).round(1)
    by_district = by_district.sort_values("no_electricity_pct", ascending=False)

    plans = df.groupby("delivery_plan").agg(awcs=("awc_id", "count"), children=("children", "sum")).reset_index()
    return {
        "available": True,
        "totals": {
            "awcs": int(len(df)),
            **{k: int(df[k].sum()) for k in GAPS},
            "all_three_gaps": int((df["gap_count"] == 3).sum()),
            "no_gaps": int((df["gap_count"] == 0).sum()),
            "children_at_awcs_without_electricity": int(df.loc[df["no_electricity"], "children"].sum()),
            "awcs_surveyed": int(df["electricity"].notna().sum()),
            "awcs_not_surveyed": int(df["electricity"].isna().sum()),
        },
        "delivery_plans": [
            {"plan": r["delivery_plan"], **PLANS[r["delivery_plan"]], "awcs": int(r["awcs"]), "children": int(r["children"])}
            for _, r in plans.sort_values("awcs", ascending=False).iterrows()
        ],
        "by_district": by_district.to_dict(orient="records"),
        "gaps": GAPS,
        "source": "AWC infrastructure survey",
        "caveat": "Field checks should confirm each gap before funding.",
    }


@router.get("/awcs")
def awcs(
    district: str = Query(...),
    plan: str = Query(None, description="Filter by delivery plan"),
    limit: int = Query(300, ge=1, le=3000),
):
    if not available():
        return {"available": False, "reason": NO_DATA, "district": district, "awcs": []}
    df = _df()
    d = df[df["district"] == district]
    if d.empty:
        raise HTTPException(status_code=404, detail=f"Unknown district: {district}")
    if plan:
        if plan not in PLANS:
            raise HTTPException(status_code=400, detail=f"plan must be one of {list(PLANS)}")
        d = d[d["delivery_plan"] == plan]
    d = d.sort_values(["gap_count", "children"], ascending=False).head(limit)
    return {"district": district, "awcs": [{
        "awc_id": r["awc_id"], "awc_name": r["awc_name"], "project": r["project"], "block": r["block"],
        "children": int(r["children"]), "women": int(r["women"]),
        "gaps": _gaps_list(r), "delivery_plan": r["delivery_plan"], "delivery_plan_label": PLANS[r["delivery_plan"]]["label"],
    } for _, r in d.iterrows()]}


@router.get("/funding-priority")
def funding_priority(
    gap: str = Query("no_electricity", description="Which gap to fund: no_electricity, no_drinking_water or insecure_storage"),
    district: str = Query(None),
    limit: int = Query(100, ge=1, le=2000),
):
    """AWCs to fix first for one infrastructure gap, ranked by children who would benefit."""
    if gap not in GAPS:
        raise HTTPException(status_code=400, detail=f"gap must be one of {list(GAPS)}")
    if not available():
        return {"available": False, "reason": NO_DATA, "gap": gap, "gap_label": GAPS[gap], "awcs_with_gap": 0, "awcs": []}
    df = _df()
    d = df[df[gap]]
    if district:
        d = d[d["district"] == district]
    d = d.sort_values(["children", "gap_count"], ascending=False)
    top = d.head(limit)
    return {
        "gap": gap,
        "gap_label": GAPS[gap],
        "awcs_with_gap": int(len(d)),
        "children_at_these_awcs": int(d["children"].sum()),
        "top_children_covered": int(top["children"].sum()),
        "awcs": [{
            "rank": i + 1, "awc_id": r["awc_id"], "awc_name": r["awc_name"], "district": r["district"],
            "project": r["project"], "block": r["block"], "children": int(r["children"]), "women": int(r["women"]),
            "other_gaps": [g for g in _gaps_list(r) if g != gap],
        } for i, (_, r) in enumerate(top.iterrows())],
    }
