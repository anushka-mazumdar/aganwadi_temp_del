"""
ICDS Integration Adapter Router — Priority 7 Step 2
=====================================================
Lightweight, non-destructive Integration Adapter layer for simulated POC
integration between:
  1. Civil Supplies Department (MLS Points, FP Shops, allocations)
  2. POSHAN Tracker (AWC beneficiary registrations & supplementary nutrition quotas)

Neither system is connected yet. Civil Supplies allocations are empty until a feed
exists; POSHAN beneficiary records come only from recorded distribution to
beneficiaries, which the department's inventory logs do not include.
"""

from fastapi import APIRouter, HTTPException, Query
from typing import Optional, List
from datetime import datetime

router = APIRouter()

ICDS_COMMODITIES = [
    "Rice", "Dal", "P. Oil", "Milk", "Eggs", "Nutrition Kits", "Balamrutham"
]

COMMODITY_TO_MODEL = {
    "rice": "thr_children",
    "dal": "thr_children",
    "p. oil": "thr_children",
    "p_oil": "thr_children",
    "milk": "thr_children",
    "eggs": "thr_children",
    "nutrition kits": "thr_pregnant_women",
    "nutrition_kits": "thr_pregnant_women",
    "balamrutham": "thr_children"
}


def commodity_matches(comm1: str, comm2: str) -> bool:
    if not comm1 or not comm2:
        return False
    c1, c2 = comm1.strip().lower(), comm2.strip().lower()
    if c1 == c2:
        return True
    m1 = COMMODITY_TO_MODEL.get(c1, c1)
    m2 = COMMODITY_TO_MODEL.get(c2, c2)
    return m1 == m2 or c1 in c2 or c2 in c1


def load_shipments_source() -> List[dict]:
    """MLS Point -> FP Shop -> AWC shipments (Civil Supplies side) of the latest month in the movement file."""
    from routers import supply_chain as sc
    st = sc.state()
    if st["empty"]:
        return []
    df = st["df"][st["df"]["source_type"] == "MLS Point"]
    if len(df):
        df = df[df["dispatch_month"] == df["dispatch_month"].max()]
    return [sc.shipment_dict(r) for r in df.to_dict("records")]


def load_distribution_source() -> List[dict]:
    from routers import icds_distribution
    return icds_distribution.load_distribution_records()


def get_civil_supplies_allocations_data() -> List[dict]:
    """Civil Supplies allocation records. There is no Civil Supplies feed yet, so none."""
    return []


def get_poshan_beneficiaries_data() -> List[dict]:
    """Generate normalized POSHAN Tracker beneficiary registration records from Priority 5 distribution data."""
    distributions = load_distribution_source()
    beneficiaries = []

    for idx, d in enumerate(distributions, 1):
        awc_id = d.get("anganwadi_id", "")
        awc_name = d.get("anganwadi_name", "")
        cat = d.get("beneficiary_category", "Children (3y-6y)")
        comm = d.get("commodity", "Rice")
        targeted = int(d.get("beneficiaries_targeted") or 100)
        quota = float(d.get("quantity_received_kg") or 500.0)

        beneficiaries.append({
            "registration_id": f"POSHAN-REG-{awc_id}-{idx:03d}",
            "anganwadi_id": awc_id,
            "anganwadi_name": awc_name,
            "district": d.get("district", ""),
            "icds_project": d.get("icds_project", ""),
            "sector": d.get("sector", ""),
            "beneficiary_category": cat,
            "beneficiaries_registered": targeted,
            "beneficiaries_active": targeted,
            "monthly_quota_kg": quota,
            "commodity": comm,
            "source_system": "POSHAN Tracker",
            "integration_mode": "File upload (live feed pending)",
            "is_demo": True
        })

    return beneficiaries


@router.get("/integration/civil-supplies/allocations")
def get_civil_supplies_allocations(
    district: Optional[str] = None,
    icds_project: Optional[str] = Query(None, alias="icds_project"),
    project: Optional[str] = Query(None, alias="project"),
    sector: Optional[str] = None,
    anganwadi_id: Optional[str] = None,
    commodity: Optional[str] = None,
    status: Optional[str] = None
):
    """
    Return normalized Civil Supplies allocation & dispatch records with optional filtering.
    """
    eff_project = (icds_project if isinstance(icds_project, str) else None) or (project if isinstance(project, str) else None)
    all_allocs = get_civil_supplies_allocations_data()
    filtered = all_allocs

    if district:
        filtered = [r for r in filtered if r.get("district", "").lower() == district.lower()]

    if eff_project:
        filtered = [r for r in filtered if r.get("icds_project", "").lower() == eff_project.lower()]

    if sector:
        filtered = [r for r in filtered if r.get("sector", "").lower() == sector.lower()]

    if anganwadi_id:
        filtered = [r for r in filtered if r.get("destination_awc", "").lower() == anganwadi_id.lower()]

    if commodity:
        filtered = [r for r in filtered if commodity_matches(commodity, r.get("commodity", ""))]

    if status:
        filtered = [r for r in filtered if r.get("status", "").lower() == status.lower()]

    # Delayed first; the page shows a manageable list, the total counts everything.
    order = {"Delayed": 0, "On Time": 1, "Delivered": 2}
    filtered = sorted(filtered, key=lambda r: order.get(r.get("status"), 3))
    return {
        "total": len(filtered),
        "records": filtered[:150],
        "filters": {
            "district": district,
            "icds_project": eff_project,
            "sector": sector,
            "anganwadi_id": anganwadi_id,
            "commodity": commodity,
            "status": status
        }
    }


@router.get("/integration/poshan/beneficiaries")
def get_poshan_beneficiaries(
    district: Optional[str] = None,
    icds_project: Optional[str] = Query(None, alias="icds_project"),
    project: Optional[str] = Query(None, alias="project"),
    sector: Optional[str] = None,
    anganwadi_id: Optional[str] = None,
    beneficiary_category: Optional[str] = None,
    commodity: Optional[str] = None
):
    """
    Return normalized POSHAN Tracker beneficiary registration & nutrition quota records with optional filtering.
    """
    eff_project = (icds_project if isinstance(icds_project, str) else None) or (project if isinstance(project, str) else None)
    all_bens = get_poshan_beneficiaries_data()
    filtered = all_bens

    if district:
        filtered = [r for r in filtered if r.get("district", "").lower() == district.lower()]

    if eff_project:
        filtered = [r for r in filtered if r.get("icds_project", "").lower() == eff_project.lower()]

    if sector:
        filtered = [r for r in filtered if r.get("sector", "").lower() == sector.lower()]

    if anganwadi_id:
        filtered = [r for r in filtered if r.get("anganwadi_id", "").lower() == anganwadi_id.lower()]

    if beneficiary_category:
        filtered = [r for r in filtered if r.get("beneficiary_category", "").lower() == beneficiary_category.lower()]

    if commodity:
        filtered = [r for r in filtered if commodity_matches(commodity, r.get("commodity", ""))]

    return {
        "total": len(filtered),
        "records": filtered[:150],
        "filters": {
            "district": district,
            "icds_project": eff_project,
            "sector": sector,
            "anganwadi_id": anganwadi_id,
            "beneficiary_category": beneficiary_category,
            "commodity": commodity
        }
    }


@router.get("/integration/status")
def get_integration_status():
    """
    Return health and connection status for Civil Supplies and POSHAN Tracker integration adapters.
    """
    allocations = get_civil_supplies_allocations_data()
    poshan_records = get_poshan_beneficiaries_data()

    return {
        "integration_mode": "File upload (live feed pending)",
        "overall_status": "Awaiting data" if not (allocations or poshan_records) else "Operational",
        "last_sync": datetime.now().isoformat(),
        "adapters": {
            "civil_supplies": {
                "status": "Awaiting live connection",
                "source": "Civil Supplies Department",
                "connected": False,
                "records_available": len(allocations)
            },
            "poshan_tracker": {
                "status": "Awaiting live connection",
                "source": "POSHAN Tracker",
                "connected": False,
                "records_available": len(poshan_records)
            }
        },
        "hierarchy_mapping": "Operational",
        "shipment_mapping": "Operational",
        "distribution_mapping": "Operational",
        "is_demo": True
    }
