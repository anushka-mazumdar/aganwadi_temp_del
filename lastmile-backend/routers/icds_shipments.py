"""
ICDS Supply Movement Tracking (Live Tracking page)
===================================================
Thin wrapper over routers/supply_chain.py, kept so existing screens and API
users keep the same URLs and response shape. Every shipment, status and risk
score is calculated from the movement file (data/supply_movements.csv):

  Rice, Dal, P. Oil                        MLS Point -> FP Shop -> Anganwadi Centre
  Milk, Eggs, Nutrition Kits, Balamrutham  Stock Point -> AWC -> beneficiaries
"""

from typing import Optional

from fastapi import APIRouter, Header, Query

from routers import supply_chain as sc

router = APIRouter()


@router.get("/shipments")
def get_shipments(
    commodity: Optional[str] = None,
    district: Optional[str] = None,
    status: Optional[str] = None,
    icds_project: Optional[str] = None,
    sector: Optional[str] = None,
    anganwadi_id: Optional[str] = None,
    limit: int = Query(100, ge=1, le=5000),
    source: str = Query("movements", description="movements or department"),
    authorization: Optional[str] = Header(default=None),
):
    """Shipments with status (On Time / Delayed / Delivered), stage, journey and delay risk. Delayed and at-risk first."""
    out = sc.movements(district=district, project=icds_project, sector=sector, awc_id=anganwadi_id, commodity=commodity,
                       status=status, open_only=False, limit=limit, offset=0, source=source, authorization=authorization)
    note = out["data"]
    out["note"] = ("Department delivery records with worker confirmations." if note["source"] == "department" else
                   f"Supply movement records, status as of {note['as_of']}.")
    return out


@router.get("/shipments/{shipment_id}")
def get_shipment(shipment_id: str, source: str = Query("movements"), authorization: Optional[str] = Header(default=None)):
    """One shipment with its full journey."""
    out = sc.movement(shipment_id, source=source, authorization=authorization)
    out["demo"] = out["is_demo"]
    return out


@router.get("/kpis")
def get_icds_kpis(
    commodity: Optional[str] = None,
    district: Optional[str] = None,
    status: Optional[str] = None,
    icds_project: Optional[str] = None,
    sector: Optional[str] = None,
    anganwadi_id: Optional[str] = None,
    source: str = Query("movements"),
    authorization: Optional[str] = Header(default=None),
):
    """Supply movement KPIs for any level of the hierarchy."""
    st = sc.state(source)
    sc._need(st)
    f = sc.scope_filters(authorization, district, icds_project, sector, anganwadi_id)
    df = sc.apply(st["df"], **f, commodity=commodity, status=status)
    note = sc.data_note(st)
    return {**sc.kpis(df), "demo": note["is_demo"], "data": note}
