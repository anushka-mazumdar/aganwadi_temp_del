"""
routers/reachability.py — Hard-to-Reach AWCs & Pre-positioning Planner
=======================================================================
NOT ACTIVE on the department's data: the score needs distance from the mandal
centre, beneficiary counts, electricity and building type, none of which are in
the four department files. Every endpoint answers {"available": false, "reason": ...}
until a file with those fields is loaded into the awc table.

The existing supply_chain_bottleneck_score (beneficiary demand x building
infrastructure) has no remoteness in it. Checked against real CAG milk
shortfalls for the 16 audited ICDS projects it shows no relationship
(Spearman -0.02), and it ranks tribal agency projects as low risk.

The reachability score below uses signals that do track real shortfalls in
those 16 projects (Spearman with CAG milk short %, project level):

    Agency / tribal district            0.75   weight 40
    Distance from mandal centre         0.50   weight 30
    Small centre (few beneficiaries)    0.30   weight 15
    No electricity                      0.21   weight 15

16 projects is a small sample and the weights were chosen with it, so the
score is a prioritisation aid, not a validated model. /validation reports the
check so it can be repeated as more delivery data arrives.

The planner recommends stocking shelf-stable rations ahead of the monsoon /
cyclone season at hard-to-reach AWCs: at the AWC itself where storage is safe
(own building + compound wall), otherwise at the nearest safe AWC in the same
ICDS project.
"""

import threading
from functools import lru_cache

import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException, Query
from sklearn.neighbors import BallTree

from db.engine import get_db
from routers import public_data

router = APIRouter()

# Districts that are largely Scheduled (tribal agency) Areas.
# Tribal agency districts in the department AWC master (26-district map: the Polavaram
# agency mandals are under Alluri Sitharama Raju there).
AGENCY_DISTRICTS = {"Alluri Sitharama Raju", "Parvathipuram Manyam"}

WEIGHTS = {"agency_area": 40, "distance_from_mandal_centre": 30, "small_centre": 15, "no_electricity": 15}
TIERS = [(70, "VERY_HARD", "Very hard to reach"), (50, "HARD", "Hard to reach"), (0, "NORMAL", "Normal access")]
SEASONS = {
    "southwest_monsoon": {"label": "Southwest monsoon (Jun–Sep)", "stock_by": "end of May"},
    "northeast_monsoon": {"label": "Northeast monsoon & cyclones (Oct–Dec)", "stock_by": "end of September"},
}
DISTANCE_CAP_KM = 40  # beyond this, distances are mostly coordinate errors
HUB_MAX_KM = 15  # farther than this, an AWC hub is impractical: use the project godown

# Scoring 55k AWCs takes about a second. Without a lock, simultaneous first
# requests each compute it in parallel and slow each other down badly.
_compute_lock = threading.RLock()
EARTH_KM = 6371.0


NO_DATA = ("No department data yet: the hard-to-reach score needs mandal distance, beneficiary counts, "
           "electricity and building type for each AWC, which the department has not shared.")


@lru_cache(maxsize=1)
def _available(_version) -> bool:
    from db.engine import query
    return bool(query("SELECT 1 FROM awc WHERE total_beneficiaries IS NOT NULL AND mandal_distance_km IS NOT NULL LIMIT 1"))


def available() -> bool:
    from db import engine
    return _available(engine._db_version)


def _no_data(**empty) -> dict:
    return {"available": False, "reason": NO_DATA, **empty}


def _tier(score):
    for threshold, code, label in TIERS:
        if score >= threshold:
            return code, label


def _scored() -> pd.DataFrame:
    with _compute_lock:
        return _scored_cached()


@lru_cache(maxsize=1)
def _scored_cached() -> pd.DataFrame:
    df = pd.read_sql("""
        SELECT awc_id, awc_name, district, project, block, lat, lon, geo_confidence,
               mandal_distance_km, total_beneficiaries, child_6m_3_count, child_3y_6_count,
               pw_count, lm_count, electricity, build_type, compound_wall,
               estimated_monthly_ration_kg, supply_chain_bottleneck_score
        FROM awc
    """, get_db())

    # Apply locations confirmed by AWWs (routers/locations.py). Their distance from the
    # mandal centre is recomputed against the centre of reliable AWCs in the same block.
    from routers import locations
    fixed = locations.accepted_locations()
    if fixed:
        reliable0 = ~df["geo_confidence"].isin(["low", "missing"]) & df["lat"].notna() & df["lon"].notna()
        centres = df[reliable0].groupby("block")[["lat", "lon"]].mean()
        for awc_id, (lat, lon) in fixed.items():
            idx = df.index[df["awc_id"] == awc_id]
            if len(idx) == 0:
                continue
            i = idx[0]
            df.loc[i, ["lat", "lon", "geo_confidence"]] = [lat, lon, "aww_confirmed"]
            block = df.at[i, "block"]
            if block in centres.index:
                c = centres.loc[block]
                df.at[i, "mandal_distance_km"] = round(locations._km(lat, lon, c["lat"], c["lon"]), 2)

    # Distance: low-confidence coordinates are unreliable, so use the project median for them.
    dist = df["mandal_distance_km"].clip(upper=DISTANCE_CAP_KM)
    reliable = ~df["geo_confidence"].isin(["low", "missing"]) & df["lat"].notna() & df["lon"].notna()
    project_median = dist.where(reliable).groupby(df["project"]).transform("median")
    df["distance_km_used"] = dist.where(reliable, project_median).fillna(dist.median())

    comp = pd.DataFrame({
        "agency_area": df["district"].isin(AGENCY_DISTRICTS).astype(float),
        "distance_from_mandal_centre": df["distance_km_used"].rank(pct=True),
        "small_centre": 1 - df["total_beneficiaries"].rank(pct=True),
        "no_electricity": (df["electricity"] == "NO").astype(float),
    })
    df["reach_score"] = sum(comp[k] * w for k, w in WEIGHTS.items()).round(1)
    for k in WEIGHTS:
        df[f"f_{k}"] = (comp[k] * WEIGHTS[k]).round(1)
    tiers = df["reach_score"].apply(_tier)
    df["tier"] = [t[0] for t in tiers]
    df["tier_label"] = [t[1] for t in tiers]
    df["children"] = df["child_6m_3_count"].fillna(0) + df["child_3y_6_count"].fillna(0)
    df["women"] = df["pw_count"].fillna(0) + df["lm_count"].fillna(0)
    df["storage_safe"] = (df["build_type"] == "Own") & (df["compound_wall"] == "YES")
    return df


def _nearest_safe_store() -> pd.DataFrame:
    with _compute_lock:
        return _nearest_safe_store_cached()


def invalidate_cache():
    """Recompute scores and hubs on next use (after an AWW location is accepted)."""
    with _compute_lock:
        _scored_cached.cache_clear()
        _nearest_safe_store_cached.cache_clear()


def warm_cache():
    """Compute scores and hubs ahead of the first request (called at startup)."""
    if not available():
        return
    _scored()
    _nearest_safe_store()


@lru_cache(maxsize=1)
def _nearest_safe_store_cached() -> pd.DataFrame:
    """
    For each AWC with reliable coordinates, the nearest storage-safe AWC (also
    with reliable coordinates) in the same ICDS project. AWCs with low-confidence
    coordinates get no hub, because the distance cannot be trusted.
    """
    df = _scored()
    out = pd.DataFrame(index=df.index, columns=["hub_awc_id", "hub_awc_name", "hub_km"], dtype=object)
    reliable = ~df["geo_confidence"].isin(["low", "missing"]) & df["lat"].notna() & df["lon"].notna()
    for _, g in df[reliable].groupby("project"):
        safe = g[g["storage_safe"]]
        if safe.empty:
            continue
        tree = BallTree(np.radians(safe[["lat", "lon"]].values), metric="haversine")
        d, i = tree.query(np.radians(g[["lat", "lon"]].values), k=1)
        out.loc[g.index, "hub_awc_id"] = safe["awc_id"].values[i[:, 0]]
        out.loc[g.index, "hub_awc_name"] = safe["awc_name"].values[i[:, 0]]
        out.loc[g.index, "hub_km"] = np.round(d[:, 0] * EARTH_KM, 1)
    return out


def _records(df: pd.DataFrame) -> list[dict]:
    """DataFrame rows as JSON-safe dicts (NaN -> None)."""
    return df.astype(object).where(pd.notna(df), None).to_dict(orient="records")


def _spearman(x, y):
    return round(float(pd.Series(x).rank().corr(pd.Series(y).rank())), 2)


@router.get("/validation")
def validation():
    """How the reachability score and the old bottleneck score track real CAG milk shortfalls."""
    if not available() or not public_data.available():
        return _no_data(projects=[], n_projects=0)
    df = _scored()
    key = {p["icds_project"]: public_data._project_key(p["icds_project"]) for p in public_data.cag_milk_by_project()["projects"]}
    by_project = df.assign(k=df["project"].map(public_data._project_key)).groupby("k").agg(
        reach=("reach_score", "mean"), bottleneck=("supply_chain_bottleneck_score", "mean"))
    rows = []
    for p in public_data.cag_milk_by_project()["projects"]:
        k = key[p["icds_project"]]
        if k in by_project.index:
            rows.append({"icds_project": p["icds_project"], "district_2025": p["district_2025"],
                         "cag_milk_short_pct": p["short_supply_pct"],
                         "avg_reach_score": round(float(by_project.loc[k, "reach"]), 1),
                         "avg_bottleneck_score": round(float(by_project.loc[k, "bottleneck"]), 1)})
    short = [r["cag_milk_short_pct"] for r in rows]
    return {
        "projects": sorted(rows, key=lambda r: r["cag_milk_short_pct"], reverse=True),
        "spearman_with_cag_shortfall": {
            "reachability_score": _spearman([r["avg_reach_score"] for r in rows], short),
            "old_bottleneck_score": _spearman([r["avg_bottleneck_score"] for r in rows], short),
        },
        "n_projects": len(rows),
        "caveat": "Only 16 audited projects, and the weights were chosen using them. Re-check as more delivery data arrives.",
    }


@router.get("/summary")
def summary():
    if not available():
        return _no_data(totals={}, by_district=[], weights=WEIGHTS, tiers=[], agency_districts=sorted(AGENCY_DISTRICTS))
    df = _scored()
    by_district = df.groupby("district").agg(
        awcs=("awc_id", "count"),
        very_hard=("tier", lambda s: int((s == "VERY_HARD").sum())),
        hard=("tier", lambda s: int((s == "HARD").sum())),
        avg_score=("reach_score", "mean"),
        children_hard=("children", lambda s: int(s[df.loc[s.index, "tier"] != "NORMAL"].sum())),
    ).reset_index()
    by_district["hard_to_reach_pct"] = ((by_district["very_hard"] + by_district["hard"]) / by_district["awcs"] * 100).round(1)
    by_district["avg_score"] = by_district["avg_score"].round(1)
    by_district = by_district.sort_values("hard_to_reach_pct", ascending=False)
    hard = df[df["tier"] != "NORMAL"]
    return {
        "totals": {
            "awcs": int(len(df)),
            "very_hard": int((df["tier"] == "VERY_HARD").sum()),
            "hard": int((df["tier"] == "HARD").sum()),
            "children_at_hard_to_reach": int(hard["children"].sum()),
            "women_at_hard_to_reach": int(hard["women"].sum()),
            "hard_to_reach_with_safe_storage": int(hard["storage_safe"].sum()),
        },
        "by_district": _records(by_district),
        "weights": WEIGHTS,
        "tiers": [{"min_score": t, "tier": c, "label": l} for t, c, l in TIERS],
        "agency_districts": sorted(AGENCY_DISTRICTS),
    }


@router.get("/awcs")
def hard_to_reach_awcs(
    district: str = Query(..., description="District (2025 name)"),
    limit: int = Query(200, ge=1, le=2000),
):
    """Hardest-to-reach AWCs in a district, with the reasons behind each score."""
    if not available():
        return _no_data(district=district, awcs=[])
    df = _scored()
    d = df[df["district"] == district]
    if d.empty:
        raise HTTPException(status_code=404, detail=f"Unknown district: {district}")
    d = d.sort_values("reach_score", ascending=False).head(limit)
    cols = ["awc_id", "awc_name", "project", "block", "lat", "lon", "reach_score", "tier", "tier_label",
            "children", "women", "distance_km_used", "electricity", "storage_safe", "geo_confidence"] + [f"f_{k}" for k in WEIGHTS]
    rows = _records(d[cols].rename(columns={f"f_{k}": k for k in WEIGHTS}))
    for r in rows:
        r["score_breakdown"] = {k: r.pop(k) for k in WEIGHTS}
        r["children"], r["women"] = int(r["children"]), int(r["women"])
        r["storage_safe"] = bool(r["storage_safe"])
    return {"district": district, "awcs": rows}


@router.get("/plan")
def preposition_plan(
    season: str = Query("southwest_monsoon", description="southwest_monsoon or northeast_monsoon"),
    months: int = Query(2, ge=1, le=3, description="Months of stock to pre-position"),
    min_tier: str = Query("HARD", description="HARD (hard + very hard) or VERY_HARD"),
):
    """Pre-positioning plan: how much shelf-stable stock to place, where, before the season."""
    if season not in SEASONS:
        raise HTTPException(status_code=400, detail=f"season must be one of {list(SEASONS)}")
    if min_tier not in ("HARD", "VERY_HARD"):
        raise HTTPException(status_code=400, detail="min_tier must be HARD or VERY_HARD")
    if not available():
        return _no_data(season={**SEASONS[season], "code": season}, months_of_stock=months, totals={}, by_project=[], top_hubs=[])

    df = _scored().join(_nearest_safe_store())
    tiers = ["VERY_HARD"] if min_tier == "VERY_HARD" else ["VERY_HARD", "HARD"]
    sel = df[df["tier"].isin(tiers)].copy()
    sel["stock_kg"] = (sel["estimated_monthly_ration_kg"].fillna(0) * months).round(1)
    hub_km = pd.to_numeric(sel["hub_km"], errors="coerce")
    sel["store_at"] = np.select(
        [sel["storage_safe"], sel["geo_confidence"].isin(["low", "missing"]) | sel["lat"].isna(), hub_km <= HUB_MAX_KM],
        ["AT_AWC", "VERIFY_LOCATION", "AT_HUB"],
        default="PROJECT_GODOWN",
    )

    proj = sel.groupby(["district", "project"]).agg(
        awcs=("awc_id", "count"),
        children=("children", "sum"),
        stock_tonnes=("stock_kg", lambda s: round(s.sum() / 1000, 1)),
        at_awc=("store_at", lambda s: int((s == "AT_AWC").sum())),
        at_hub=("store_at", lambda s: int((s == "AT_HUB").sum())),
        project_godown=("store_at", lambda s: int((s == "PROJECT_GODOWN").sum())),
        verify_location=("store_at", lambda s: int((s == "VERIFY_LOCATION").sum())),
        hubs=("hub_awc_id", lambda s: int(s[sel.loc[s.index, "store_at"] == "AT_HUB"].nunique())),
        avg_hub_km=("hub_km", lambda s: round(float(pd.to_numeric(s[sel.loc[s.index, "store_at"] == "AT_HUB"]).mean()), 1)
                    if (sel.loc[s.index, "store_at"] == "AT_HUB").any() else None),
    ).reset_index().sort_values("stock_tonnes", ascending=False)

    hubs = sel[sel["store_at"] == "AT_HUB"].groupby(["project", "hub_awc_id", "hub_awc_name"]).agg(
        serves_awcs=("awc_id", "count"), stock_tonnes=("stock_kg", lambda s: round(s.sum() / 1000, 2)),
        max_km=("hub_km", lambda s: float(pd.to_numeric(s).max())),
    ).reset_index().sort_values("stock_tonnes", ascending=False)

    bal = public_data.cag_balamrutham_monthly().get("months", [])
    bad = [m["month"] for m in bal if m["short_pct"] is not None and m["short_pct"] > 40]
    monsoon_bad = [m for m in bad if int(m[5:7]) in (6, 7, 8, 9, 10, 11, 12)]

    return {
        "available": True,
        "season": {**SEASONS[season], "code": season},
        "months_of_stock": months,
        "tiers_included": tiers,
        "totals": {
            "awcs": int(len(sel)),
            "children": int(sel["children"].sum()),
            "women": int(sel["women"].sum()),
            "stock_tonnes": round(float(sel["stock_kg"].sum()) / 1000, 1),
            "store_at_awc": int((sel["store_at"] == "AT_AWC").sum()),
            "store_at_hub": int((sel["store_at"] == "AT_HUB").sum()),
            "store_at_project_godown": int((sel["store_at"] == "PROJECT_GODOWN").sum()),
            "verify_location_first": int((sel["store_at"] == "VERIFY_LOCATION").sum()),
            "hubs_needed": int(len(hubs)),
        },
        "by_project": _records(proj),
        "top_hubs": _records(hubs.head(25)),
        "evidence": {
            "months_over_40pct_short": bad,
            "of_which_jun_to_dec": monsoon_bad,
            "note": f"{len(monsoon_bad)} of the {len(bad)} worst Balamrutham months (CAG, 2019–22) fell in Jun–Dec. Statewide data only; the seasonal link is a hypothesis to confirm with district delivery records.",
        },
        "method": (f"Stock = estimated monthly SNP ration for the AWC (all commodities, from beneficiary counts) x months. "
                   f"Safe storage = own building with compound wall. Hub = nearest safe AWC in the same ICDS project, "
                   f"within {HUB_MAX_KM} km; otherwise the project godown. AWCs with unreliable GPS are listed for location checks first."),
    }
