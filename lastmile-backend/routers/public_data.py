"""
routers/public_data.py — Published Government Benchmarks
=========================================================
Serves official, citable datasets that complement the AP WD&CW records:

  - CAG AP Report No. 5 of 2025 (audit period Apr 2019 - Mar 2022):
      milk short supply by ICDS project, egg short supply by district,
      Balamrutham statewide monthly indent vs received
  - Rajya Sabha Session 259, Unstarred Q.3831: main vs mini AWCs by district (26 districts)
  - Poshan Tracker state snapshot (2 Dec 2023): service delivery and nutrition outcomes

These are historical / aggregate figures, not live AWC-level transactions.
Every response carries a "source" block so the UI can cite it.

NOT ACTIVE: the repository holds only the department's four datasets, so the
published files are not included. Each endpoint answers
{"available": false, "reason": ...} until its file is placed in data/public_sources.
"""

import functools

import os
import re
from functools import lru_cache

import pandas as pd
from fastapi import APIRouter, HTTPException

from db.build import DATA_DIR
from db.engine import query

router = APIRouter()

SOURCES_DIR = os.path.join(DATA_DIR, "public_sources")

CAG_SOURCE = {
    "name": "CAG Andhra Pradesh, Report No. 5 of 2025",
    "period": "Apr 2019 - Mar 2022",
    "url": "https://cag.gov.in/webroot/uploads/download_audit_report/2025/PCA-Report-No.5-of-2025_English-069aaf17d2b0187.40331878.pdf",
    "note": "Historical audit-period aggregates; not current or AWC-level transactions.",
}
RS_AWC_SOURCE = {
    "name": "Rajya Sabha Session 259, Unstarred Question 3831, Annexure A(i)",
    "note": "Official AWC counts for the 26-district boundaries (before Polavaram and Markapuram were formed).",
}
POSHAN_SOURCE = {
    "name": "Poshan Tracker state-wise dashboard",
    "as_of": "2023-12-02",
    "note": "Self-reported by AWWs through Poshan Tracker. Coverage indicators may reflect reporting gaps.",
}

# CAG appendix project names that differ from the AP GIS project names.
PROJECT_ALIASES = {"RAJAMPET": "RAJAMPETA", "ONGOLEURBAN": "ONGOLE", "ARAKUVALLEY": "ARAKU"}

# Rajya Sabha district spellings -> district names used in the department's AWC master.
RS_DISTRICT_ALIASES = {
    "Manyam": "Parvathipuram Manyam",
    "Alluri Sitharamaraju": "Alluri Sitharama Raju",
    "Konaseema": "Dr.B.R.Ambedkar Konaseema",
    "SPS Nellore": "SPSR Nellore",
    "Tirupathi": "Tirupati",
    "Ananthapuram": "Anantapur",
    "Sri Satyasai": "Sri Sathya Sai",
    "YSR Kadapa": "YSR",
    "Kadapa": "YSR",
}


NO_DATA = "No department data yet: published benchmark figures (CAG audit, Rajya Sabha, Poshan Tracker) are not loaded."
FILES = {
    "milk": "cag_milk_by_project_2019_2022.csv", "eggs": "cag_eggs_by_district_2019_2022.csv",
    "balamrutham": "cag_balamrutham_monthly_2019_2022.csv", "awc_types": "rajya_sabha_259_3831_awc_types_by_district.csv",
    "poshan": "poshan_tracker_growth_by_state_2023-12-02.csv",
}


def available(name: str = "milk") -> bool:
    return os.path.exists(os.path.join(SOURCES_DIR, FILES[name]))


def _needs(name: str, **empty):
    """Answer "no data yet" (with empty lists, so screens still render) when the file is not loaded."""
    def wrap(fn):
        @functools.wraps(fn)
        def inner(*a, **k):
            if not available(name):
                return {"available": False, "reason": NO_DATA, **empty}
            return {"available": True, **fn(*a, **k)}
        return inner
    return wrap


def _project_key(name: str) -> str:
    key = re.sub(r"[^A-Z]", "", str(name).upper())
    return PROJECT_ALIASES.get(key, key)


@lru_cache(maxsize=None)
def _read(filename: str) -> pd.DataFrame:
    path = os.path.join(SOURCES_DIR, filename)
    if not os.path.exists(path):
        raise HTTPException(status_code=500, detail=f"Public dataset missing: {filename}")
    return pd.read_csv(path)


@lru_cache(maxsize=None)
def _project_districts() -> dict:
    """Map normalised ICDS project name -> current (2025) district from the AWC master."""
    rows = query("""
        SELECT project, district, COUNT(*) AS n
        FROM awc
        GROUP BY project, district
    """)
    best = {}
    for r in rows:
        key = _project_key(r["project"])
        if key not in best or r["n"] > best[key][1]:
            best[key] = (r["district"], r["n"])
    return {k: v[0] for k, v in best.items()}


def _pct(part, whole):
    return round(float(part) / float(whole) * 100, 1) if whole else None


@router.get("/cag/milk")
@_needs("milk", projects=[], summary={})
def cag_milk_by_project():
    """Milk short supply by ICDS project, mapped to current districts, worst first."""
    df = _read("cag_milk_by_project_2019_2022.csv")
    districts = _project_districts()
    rows = []
    for _, r in df.iterrows():
        indent = r["milk_indent_litres_apr2019_mar2022"]
        short = r["milk_short_supply_litres_apr2019_mar2022"]
        rows.append({
            "icds_project": r["icds_project"],
            "district_as_reported": r["district_as_reported"],
            "district_2025": districts.get(_project_key(r["icds_project"])),
            "awcs_in_audit": int(r["number_of_awcs"]),
            "months_with_short_supply": int(r["months_with_short_supply"]),
            "indent_litres": int(indent),
            "supplied_litres": int(r["milk_supplied_litres_apr2019_mar2022"]),
            "short_litres": int(short),
            "short_supply_pct": _pct(short, indent),
        })
    rows.sort(key=lambda x: x["short_supply_pct"], reverse=True)
    total_indent = sum(r["indent_litres"] for r in rows)
    total_short = sum(r["short_litres"] for r in rows)
    return {
        "projects": rows,
        "summary": {
            "projects_audited": len(rows),
            "total_short_supply_pct": _pct(total_short, total_indent),
            "projects_over_40pct_short": sum(1 for r in rows if r["short_supply_pct"] > 40),
        },
        "source": {**CAG_SOURCE, "appendix": "Appendix 4.9"},
    }


@router.get("/cag/eggs")
@_needs("eggs", districts=[])
def cag_eggs_by_district():
    """Egg short supply by (pre-2022) district."""
    df = _read("cag_eggs_by_district_2019_2022.csv")
    rows = [{
        "district_as_reported": r["district_as_reported"],
        "projects": int(r["number_of_projects"]),
        "awcs": int(r["number_of_awcs"]),
        "months_covered": int(r["months_in_audit_period"]),
        "indent_qty": int(r["egg_indent_quantity"]),
        "supplied_qty": int(r["egg_supplied_quantity"]),
        "short_qty": int(r["egg_short_supply_quantity"]),
        "short_supply_pct": _pct(r["egg_short_supply_quantity"], r["egg_indent_quantity"]),
    } for _, r in df.iterrows()]
    rows.sort(key=lambda x: x["short_supply_pct"], reverse=True)
    return {
        "districts": rows,
        "note": "District names are pre-2022 boundaries. Months covered differ by district, so compare percentages, not totals.",
        "source": {**CAG_SOURCE, "appendix": "Appendix 4.11(a)"},
    }


@router.get("/cag/balamrutham")
@_needs("balamrutham", months=[], summary={})
def cag_balamrutham_monthly():
    """
    Statewide Balamrutham indent vs received per month. Months missing from the
    CAG appendix are returned with null values so charts show a gap instead of
    interpolating. Rows that do not reconcile in the source are excluded from
    totals and flagged.
    """
    df = _read("cag_balamrutham_monthly_2019_2022.csv")
    by_month = {r["month_iso"]: r for _, r in df.iterrows()}
    months = pd.period_range("2019-04", "2022-03", freq="M").astype(str)

    series, excluded = [], []
    for m in months:
        r = by_month.get(m)
        if r is None:
            series.append({"month": m, "indent_mt": None, "received_mt": None, "short_pct": None, "status": "not_reported"})
            continue
        ok = r["row_arithmetic_check"] == "OK"
        if not ok:
            excluded.append(m)
        series.append({
            "month": m,
            "indent_mt": float(r["indent_placed_mt"]),
            "received_mt": float(r["received_mt"]),
            "short_pct": _pct(r["indent_placed_mt"] - r["received_mt"], r["indent_placed_mt"]) if ok else None,
            "status": "ok" if ok else "source_row_does_not_reconcile",
        })

    valid = df[df["row_arithmetic_check"] == "OK"]
    return {
        "months": series,
        "summary": {
            "months_reported": int(len(df)),
            "months_not_reported": sum(1 for s in series if s["status"] == "not_reported"),
            "total_indent_mt": round(float(valid["indent_placed_mt"].sum()), 1),
            "total_received_mt": round(float(valid["received_mt"].sum()), 1),
            "short_supply_pct": _pct(valid["indent_placed_mt"].sum() - valid["received_mt"].sum(), valid["indent_placed_mt"].sum()),
            "months_over_40pct_short": int((valid["received_mt"] / valid["indent_placed_mt"] < 0.6).sum()),
            "excluded_months": excluded,
        },
        "source": {**CAG_SOURCE, "appendix": "Appendix 4.10"},
    }


@router.get("/awc-types")
@_needs("awc_types", districts=[], summary={})
def awc_types_by_district():
    """Main vs mini AWCs per district (official), compared with the AP GIS master count."""
    df = _read("rajya_sabha_259_3831_awc_types_by_district.csv")
    df = df[df["SI. No."].astype(str) != "Total"]
    master = {r["district"]: r["n"] for r in query("SELECT district, COUNT(*) AS n FROM awc GROUP BY district")}

    rows = []
    for _, r in df.iterrows():
        name = RS_DISTRICT_ALIASES.get(r["Name of the District"], r["Name of the District"])
        total = int(r["Total Number of AWCs"])
        mini = int(r["Mini-AWC"])
        rows.append({
            "district": name,
            "main_awcs": int(r["Main AWC"]),
            "mini_awcs": mini,
            "total_awcs": total,
            "mini_awc_pct": _pct(mini, total),
            "awcs_in_master": master.get(name),
        })
    rows.sort(key=lambda x: x["mini_awc_pct"], reverse=True)
    official_total = sum(r["total_awcs"] for r in rows)
    master_total = sum(master.values())
    return {
        "districts": rows,
        "summary": {
            "official_total_awcs": official_total,
            "official_mini_awcs": sum(r["mini_awcs"] for r in rows),
            "master_total_awcs": master_total,
            "difference": master_total - official_total,
            "districts_not_in_official_list": sorted(set(master) - {r["district"] for r in rows}),
        },
        "source": RS_AWC_SOURCE,
    }


@router.get("/poshan/ap")
@_needs("poshan", andhra_pradesh={}, india={}, caveats=[])
def poshan_ap_snapshot():
    """Andhra Pradesh vs all-India service delivery and nutrition outcomes."""
    df = _read("poshan_tracker_growth_by_state_2023-12-02.csv")

    def indicators(state):
        match = df[df["state"].str.upper() == state.upper()]
        if match.empty:
            raise HTTPException(status_code=500, detail=f"Poshan Tracker row missing for {state}")
        r = match.iloc[0]
        return {
            "awcs": int(r["awc_total"]),
            "districts": int(r["districts"]),
            "eligible_beneficiaries": int(r["eligible_beneficiaries"]),
            "hcm_21d_pct": _pct(r["hcm_21d"], r["children_3to6y_hcm_eligible"]),
            "thr_21d_pct": _pct(r["thr_21d"], r["thr_eligible"]),
            "awc_open_21d_pct": _pct(r["awc_21d"], r["awc_total"]),
            "children_measured_pct": round(float(r["children_measured_0to6y_prop"]), 1),
            "stunting_pct": int(r["stunting_0to6y"]),
            "underweight_pct": int(r["underweight_0to6y"]),
            "wasting_pct": int(r["wasting_0to5y"]),
            "own_building_pct": _pct(r["awc_own_building"], r["awc_total"]),
            "toilet_pct": _pct(r["awc_toilet"], r["awc_total"]),
            "drinking_water_pct": _pct(r["awc_drinking_water"], r["awc_total"]),
        }

    return {
        "andhra_pradesh": indicators("Andhra Pradesh"),
        "india": indicators("INDIA"),
        "caveats": [
            "Hot cooked meal coverage for AP is far below the national figure; this may be a Poshan Tracker reporting gap rather than a supply failure.",
        ],
        "source": POSHAN_SOURCE,
    }


@router.get("/sources")
def list_sources():
    """Published datasets the platform can use, for citation in the UI (only those loaded)."""
    if not any(available(n) for n in FILES):
        return {"available": False, "reason": NO_DATA, "sources": []}
    return {"sources": [
        {**CAG_SOURCE, "datasets": ["Milk by ICDS project (App. 4.9)", "Balamrutham monthly (App. 4.10)", "Eggs by district (App. 4.11(a))"]},
        {**RS_AWC_SOURCE, "datasets": ["Main vs mini AWCs by district"]},
        {**POSHAN_SOURCE, "datasets": ["State-wise service delivery and growth monitoring"]},
        {"name": "Rajya Sabha Session 251, Unstarred Question 2230, Annexure II",
         "datasets": ["Projects, AWCs and beneficiaries by district (13 pre-2022 districts)"],
         "note": "Reference baseline only; not shown in charts."},
    ]}
