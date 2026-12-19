"""
ICDS Beneficiary Distribution Router — Priority 5 Step 2
===========================================================
Dedicated, hierarchy-aware ICDS Beneficiary Distribution API.

Provides distribution tracking for ICDS commodities, beneficiary categories,
distribution progress, coverage percentage, and stock remaining at Anganwadi Centres (AWCs).

Calculated from the supply movement file (received and distributed quantity per
shipment); quantities are in each commodity's own unit (kg, litres, eggs, kits).
"""

from fastapi import APIRouter, Header, HTTPException, Query
from typing import Optional, List

router = APIRouter()

VALID_COMMODITIES = [
    "Rice", "Dal", "P. Oil", "Milk", "Eggs", "Nutrition Kits", "Balamrutham"
]

VALID_BENEFICIARY_CATEGORIES = [
    "All beneficiaries",
    "Pregnant & Lactating Women",
    "Children (6m-3y)",
    "Children (3y-6y)",
    "Pregnant Women",
    "Lactating Mothers"
]

VALID_STATUSES = ["Completed", "In Progress", "Pending"]


CATEGORY = {"total": "All beneficiaries", "women": "Pregnant & Lactating Women", "child_6m_3": "Children (6m-3y)"}


def load_distribution_records(latest_month_only: bool = True) -> List[dict]:
    """Distribution to beneficiaries, from the movement file: what each AWC received and handed out."""
    import pandas as pd
    from routers import supply_chain as sc
    st = sc.state()
    if st["empty"]:
        return []
    # Only deliveries whose hand-out to beneficiaries was recorded. The department's
    # inventory logs stop at receipt at the AWC, so today this is empty.
    df = st["df"][st["df"]["delivered"] & st["df"]["distributed_qty"].notna()]
    if latest_month_only and len(df):
        last = df["dispatch_month"].max()
        df = df[df["dispatch_month"] == last]
    out = []
    for r in df.to_dict("records"):
        who = sc.COMMODITY_PEOPLE.get(r["commodity"], "total")
        target = int(r.get(who) or 0)
        got = float(r["received_qty"]) if pd.notna(r["received_qty"]) else float(r["quantity"] or 0)
        given = float(r["distributed_qty"]) if pd.notna(r["distributed_qty"]) else 0.0
        share = given / got if got else 0.0
        out.append({
            "distribution_id": f"DIST-{r['movement_id']}", "shipment_id": r["movement_id"], "state": "Andhra Pradesh",
            "district": r["district"], "icds_project": r["project"], "sector": r["sector"],
            "anganwadi_id": r["awc_id"], "anganwadi_name": r["awc_name"], "commodity": r["commodity"],
            "beneficiary_category": CATEGORY[who], "beneficiaries_targeted": target,
            "beneficiaries_served": int(round(target * min(share, 1.0))), "unit": r["unit"],
            "quantity_received_kg": round(got, 1), "quantity_distributed_kg": round(given, 1),
            "stock_remaining_kg": round(max(got - given, 0.0), 1),
            "distribution_date": pd.Timestamp(r["awc_received_time"]).strftime("%Y-%m-%d"),
            "distribution_status": "Completed" if share >= 0.95 else ("In Progress" if given > 0 else "Pending"),
            "distribution_percentage": round(min(share, 1.0) * 100, 1),
            "last_updated": pd.Timestamp(r["awc_received_time"]).isoformat(),
            "is_demo": r["data_source"] == "demo",
        })
    return out


def filter_distribution_records(
    records: List[dict],
    district: Optional[str] = None,
    icds_project: Optional[str] = None,
    sector: Optional[str] = None,
    anganwadi_id: Optional[str] = None,
    commodity: Optional[str] = None,
    beneficiary_category: Optional[str] = None,
    distribution_status: Optional[str] = None
) -> List[dict]:
    """Apply hierarchy and attribute filters to distribution records."""
    result = records

    if district:
        result = [r for r in result if r.get("district", "").lower() == district.lower()]

    if icds_project:
        result = [r for r in result if r.get("icds_project", "").lower() == icds_project.lower()]

    if sector:
        result = [r for r in result if r.get("sector", "").lower() == sector.lower()]

    if anganwadi_id:
        result = [r for r in result if r.get("anganwadi_id", "").lower() == anganwadi_id.lower()]

    if commodity:
        result = [r for r in result if r.get("commodity", "").lower() == commodity.lower()]

    if beneficiary_category:
        result = [r for r in result if r.get("beneficiary_category", "").lower() == beneficiary_category.lower()]

    if distribution_status:
        result = [r for r in result if r.get("distribution_status", "").lower() == distribution_status.lower()]

    return result


@router.get("/distribution")
def get_distributions(
    district: Optional[str] = None,
    icds_project: Optional[str] = Query(None, alias="icds_project"),
    project: Optional[str] = Query(None, alias="project"),
    sector: Optional[str] = None,
    anganwadi_id: Optional[str] = None,
    commodity: Optional[str] = None,
    beneficiary_category: Optional[str] = None,
    distribution_status: Optional[str] = Query(None, alias="distribution_status"),
    status: Optional[str] = Query(None, alias="status"),
    authorization: Optional[str] = Header(default=None),
):
    """
    Return distribution records with optional hierarchy, commodity, category, and status filters.
    """
    # Parameter normalization
    eff_project = (icds_project if isinstance(icds_project, str) else None) or (project if isinstance(project, str) else None)
    eff_status = (distribution_status if isinstance(distribution_status, str) else None) or (status if isinstance(status, str) else None)

    # Input validation
    if commodity:
        matched_comm = [c for c in VALID_COMMODITIES if c.lower() == commodity.lower()]
        if not matched_comm:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid commodity '{commodity}'. Supported commodities are: {', '.join(VALID_COMMODITIES)}"
            )
    if beneficiary_category:
        matched_cat = [c for c in VALID_BENEFICIARY_CATEGORIES if c.lower() == beneficiary_category.lower()]
        if not matched_cat:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid beneficiary category '{beneficiary_category}'. Supported categories are: {', '.join(VALID_BENEFICIARY_CATEGORIES)}"
            )
    if eff_status:
        matched_stat = [s for s in VALID_STATUSES if s.lower() == eff_status.lower()]
        if not matched_stat:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid distribution status '{eff_status}'. Supported statuses are: {', '.join(VALID_STATUSES)}"
            )

    from routers import supply_chain as sc
    area = sc.scope_filters(authorization, district, eff_project, sector, anganwadi_id)
    district, eff_project, sector, anganwadi_id = area.get("district"), area.get("project"), area.get("sector"), area.get("awc_id")
    records = load_distribution_records()
    filtered = filter_distribution_records(
        records=records,
        district=district,
        icds_project=eff_project,
        sector=sector,
        anganwadi_id=anganwadi_id,
        commodity=commodity,
        beneficiary_category=beneficiary_category,
        distribution_status=eff_status
    )
    # Least-distributed first; the summary endpoint gives the totals for all records.
    filtered.sort(key=lambda r: (r["distribution_percentage"], -r["beneficiaries_targeted"]))
    return filtered[:150]


@router.get("/distribution/summary")
def get_distribution_summary(
    district: Optional[str] = None,
    icds_project: Optional[str] = Query(None, alias="icds_project"),
    project: Optional[str] = Query(None, alias="project"),
    sector: Optional[str] = None,
    anganwadi_id: Optional[str] = None,
    commodity: Optional[str] = None,
    beneficiary_category: Optional[str] = None,
    distribution_status: Optional[str] = Query(None, alias="distribution_status"),
    status: Optional[str] = Query(None, alias="status"),
    authorization: Optional[str] = Header(default=None),
):
    """
    Return aggregated distribution KPIs based on selected filters.
    All values are dynamically calculated from demo distribution records.
    """
    eff_project = (icds_project if isinstance(icds_project, str) else None) or (project if isinstance(project, str) else None)
    eff_status = (distribution_status if isinstance(distribution_status, str) else None) or (status if isinstance(status, str) else None)

    from routers import supply_chain as sc
    area = sc.scope_filters(authorization, district, eff_project, sector, anganwadi_id)
    district, eff_project, sector, anganwadi_id = area.get("district"), area.get("project"), area.get("sector"), area.get("awc_id")
    records = load_distribution_records()
    filtered = filter_distribution_records(
        records=records,
        district=district,
        icds_project=eff_project,
        sector=sector,
        anganwadi_id=anganwadi_id,
        commodity=commodity,
        beneficiary_category=beneficiary_category,
        distribution_status=eff_status
    )

    total_targeted = sum(r.get("beneficiaries_targeted", 0) for r in filtered)
    total_served = sum(r.get("beneficiaries_served", 0) for r in filtered)
    total_received = sum(r.get("quantity_received_kg", 0.0) for r in filtered)
    total_distributed = sum(r.get("quantity_distributed_kg", 0.0) for r in filtered)
    total_remaining = sum(r.get("stock_remaining_kg", 0.0) for r in filtered)

    completed = sum(1 for r in filtered if r.get("distribution_status") == "Completed")
    in_progress = sum(1 for r in filtered if r.get("distribution_status") == "In Progress")
    pending = sum(1 for r in filtered if r.get("distribution_status") == "Pending")

    coverage_pct = round((total_served / total_targeted * 100), 2) if total_targeted > 0 else 0.0

    return {
        "total_beneficiaries_targeted": total_targeted,
        "total_beneficiaries_served": total_served,
        "total_quantity_received": round(total_received, 2),
        "total_quantity_distributed": round(total_distributed, 2),
        "total_stock_remaining": round(total_remaining, 2),
        "completed_distributions": completed,
        "in_progress_distributions": in_progress,
        "pending_distributions": pending,
        "distribution_coverage_percentage": coverage_pct,
        "total_records": len(filtered),
        "filters": {
            "district": district,
            "icds_project": eff_project,
            "sector": sector,
            "anganwadi_id": anganwadi_id,
            "commodity": commodity,
            "beneficiary_category": beneficiary_category,
            "distribution_status": eff_status
        }
    }


@router.get("/distribution/by-awc/{anganwadi_id}")
def get_distribution_by_awc(anganwadi_id: str):
    """
    Return distribution information and summary metrics for a specific Anganwadi Centre.
    """
    records = load_distribution_records()
    awc_records = [r for r in records if r.get("anganwadi_id", "").lower() == anganwadi_id.lower()]

    if not awc_records:
        raise HTTPException(
            status_code=404,
            detail=f"Anganwadi Centre '{anganwadi_id}' not found in distribution records."
        )

    first = awc_records[0]
    total_targeted = sum(r.get("beneficiaries_targeted", 0) for r in awc_records)
    total_served = sum(r.get("beneficiaries_served", 0) for r in awc_records)
    total_received = sum(r.get("quantity_received_kg", 0.0) for r in awc_records)
    total_distributed = sum(r.get("quantity_distributed_kg", 0.0) for r in awc_records)
    total_remaining = sum(r.get("stock_remaining_kg", 0.0) for r in awc_records)

    coverage_pct = round((total_served / total_targeted * 100), 2) if total_targeted > 0 else 0.0

    return {
        "anganwadi_id": first.get("anganwadi_id"),
        "anganwadi_name": first.get("anganwadi_name"),
        "district": first.get("district"),
        "icds_project": first.get("icds_project"),
        "sector": first.get("sector"),
        "state": first.get("state"),
        "summary": {
            "total_beneficiaries_targeted": total_targeted,
            "total_beneficiaries_served": total_served,
            "total_quantity_received": round(total_received, 2),
            "total_quantity_distributed": round(total_distributed, 2),
            "total_stock_remaining": round(total_remaining, 2),
            "distribution_coverage_percentage": coverage_pct,
            "total_distributions": len(awc_records)
        },
        "distributions": awc_records
    }


@router.get("/distribution/{distribution_id}")
def get_distribution_by_id(distribution_id: str):
    """
    Return complete details for a single distribution record.
    """
    records = load_distribution_records()
    for r in records:
        if r.get("distribution_id", "").lower() == distribution_id.lower():
            return r

    raise HTTPException(
        status_code=404,
        detail=f"Distribution record '{distribution_id}' not found."
    )
