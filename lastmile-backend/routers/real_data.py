"""
routers/real_data.py — AP ICDS Real Data API Router
=====================================================
Serves unified API endpoints backed by the real AP WDCW datasets:
  - AWC Master Directory & Statewide 55,569 AWC network
  - Supplier & Vehicle Fleet
  - Commodity Inventory (BS Kits — non-perishables with delivery status)
  - Commodity Inventory (Eggs — perishables, with robust parsing & cold-chain intelligence)
  - Real GeoJSON and administrative hierarchy

All queries hit the file-backed SQLite relational DB (db/lastmile.db).
Every endpoint in this router includes a "data_sources" list.
"""

from fastapi import APIRouter, Query, HTTPException, Body
from typing import Optional, List, Dict, Any
import pandas as pd
import os

from db.engine import query, refresh_db, get_db
from db.build import DATA_DIR
from db.egg_parser import parse_egg_records

router = APIRouter()

DEFAULT_DATA_SOURCES = [
    "AP Department of Women Development and Child Welfare (WD&CW)",
    "WD&CW AWC master",
    "WD&CW supplier vehicle details",
    "WD&CW BS Kit and egg inventory logs",
]


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# 0. REAL DATA STATEWIDE NETWORK & STATS
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.get("/stats")
def get_real_data_stats():
    """
    Statewide network analytics: totals, counts by district (28),
    counts by geo_confidence, counts by data_source, infrastructure stats,
    and BS kit delivery status counts.
    """
    total_row = query("""
        SELECT
            COUNT(*) as total_awcs,
            SUM(total_beneficiaries) as total_beneficiaries,
            COUNT(DISTINCT district) as total_districts,
            COUNT(DISTINCT project) as total_projects,
            COUNT(electricity) as infra_surveyed,
            SUM(CASE WHEN UPPER(TRIM(electricity)) IN ('NO', '0', 'FALSE') THEN 1 ELSE 0 END) as awcs_without_electricity,
            SUM(CASE WHEN UPPER(TRIM(drinking_water)) IN ('NO', '0', 'FALSE') THEN 1 ELSE 0 END) as awcs_without_drinking_water,
            ROUND(100.0 * SUM(CASE WHEN UPPER(TRIM(electricity)) IN ('NO', '0', 'FALSE') THEN 1 ELSE 0 END) / COUNT(electricity), 1) as pct_without_electricity,
            ROUND(100.0 * SUM(CASE WHEN UPPER(TRIM(drinking_water)) IN ('NO', '0', 'FALSE') THEN 1 ELSE 0 END) / COUNT(drinking_water), 1) as pct_without_drinking_water
        FROM awc
    """)[0]

    by_district = query("""
        SELECT district, COUNT(*) as count, SUM(total_beneficiaries) as beneficiaries
        FROM awc
        GROUP BY district
        ORDER BY count DESC
    """)

    by_geo_confidence = query("""
        SELECT geo_confidence, COUNT(*) as count
        FROM awc
        GROUP BY geo_confidence
        ORDER BY count DESC
    """)

    by_data_source = query("""
        SELECT data_source, COUNT(*) as count
        FROM awc
        GROUP BY data_source
    """)

    bskit_status = query("""
        SELECT delivery_status, COUNT(*) as count
        FROM commodity_bskit
        GROUP BY delivery_status
        ORDER BY count DESC
    """)

    return {
        "total_awcs": total_row["total_awcs"],
        "total_beneficiaries": total_row["total_beneficiaries"],
        "total_districts": total_row["total_districts"],
        "total_projects": total_row["total_projects"],
        "pct_without_electricity": total_row["pct_without_electricity"],
        "pct_without_drinking_water": total_row["pct_without_drinking_water"],
        "infrastructure_survey": {
            "name": "AWC infrastructure survey (not shared by the department yet)",
            "awcs_surveyed": total_row["infra_surveyed"],
            "awcs_not_surveyed": total_row["total_awcs"] - total_row["infra_surveyed"],
            "awcs_without_electricity": total_row["awcs_without_electricity"],
            "awcs_without_drinking_water": total_row["awcs_without_drinking_water"],
        },
        "counts_by_district": by_district,
        "counts_by_geo_confidence": {r["geo_confidence"]: r["count"] for r in by_geo_confidence},
        "counts_by_data_source": {r["data_source"]: r["count"] for r in by_data_source},
        "bskit_delivery_status_counts": {r["delivery_status"]: r["count"] for r in bskit_status},
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/awc")
def list_awcs(
    district: Optional[str] = None,
    project: Optional[str] = None,
    block: Optional[str] = None,
    gp: Optional[str] = Query(None, alias="gp"),
    q: Optional[str] = Query(None, description="Search by AWC name or ID"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """
    Filter statewide AWCs by district, project, block, GP, or search query.
    Paginated with max 500 per page.
    """
    sql = "SELECT * FROM awc WHERE 1=1"
    params = []

    if district:
        sql += " AND LOWER(district) = LOWER(?)"
        params.append(district.strip())
    if project:
        sql += " AND LOWER(project) = LOWER(?)"
        params.append(project.strip())
    if block:
        sql += " AND LOWER(block) = LOWER(?)"
        params.append(block.strip())
    if gp:
        sql += " AND LOWER(gram_panchayat) = LOWER(?)"
        params.append(gp.strip())
    if q:
        sql += " AND (LOWER(awc_name) LIKE LOWER(?) OR awc_id LIKE ?)"
        q_term = f"%{q.strip()}%"
        params.extend([q_term, q_term])

    count_sql = sql.replace("SELECT *", "SELECT COUNT(*) as cnt", 1)
    total = query(count_sql, tuple(params))[0]["cnt"]

    sql += " ORDER BY awc_id LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    rows = query(sql, tuple(params))
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "data": rows,
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/awc/geojson")
def get_awc_geojson(
    district: Optional[str] = None,
    project: Optional[str] = None,
    block: Optional[str] = None,
    limit: int = Query(5000, ge=1, le=5000),
):
    """
    Return GeoJSON points for AWCs.
    Requires at least one filter: district, project, or block. Max 5,000 points.
    Includes delivery_status from commodity_bskit where available.
    """
    if not (district or project or block):
        raise HTTPException(
            status_code=400,
            detail="Filter by district, project, or block is required (max 5,000 points)"
        )

    sql = """
        SELECT
            a.awc_id, a.awc_name, a.district, a.district_26, a.project, a.block,
            a.gram_panchayat, a.lat, a.lon, a.geo_confidence, a.total_beneficiaries,
            a.electricity, a.drinking_water, a.toilet, a.build_type,
            a.infra_risk_category, a.bottleneck_priority_flag,
            b.delivery_status
        FROM awc a
        LEFT JOIN commodity_bskit b ON a.awc_id = b.AWCID
        WHERE a.lat IS NOT NULL AND a.lon IS NOT NULL
    """
    params = []
    if district:
        sql += " AND LOWER(a.district) = LOWER(?)"
        params.append(district.strip())
    if project:
        sql += " AND LOWER(a.project) = LOWER(?)"
        params.append(project.strip())
    if block:
        sql += " AND LOWER(a.block) = LOWER(?)"
        params.append(block.strip())

    sql += " ORDER BY a.awc_id LIMIT ?"
    params.append(limit)

    rows = query(sql, tuple(params))

    features = []
    for r in rows:
        try:
            lat = float(r["lat"])
            lon = float(r["lon"])
        except (ValueError, TypeError):
            continue

        features.append({
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [lon, lat],
            },
            "properties": {
                "awc_id": str(r["awc_id"]),
                "awc_name": r["awc_name"],
                "district": r["district"],
                "district_26": r["district_26"],
                "project": r["project"],
                "block": r["block"],
                "gram_panchayat": r["gram_panchayat"],
                "total_beneficiaries": r["total_beneficiaries"],
                "electricity": r["electricity"],
                "drinking_water": r["drinking_water"],
                "toilet": r["toilet"],
                "build_type": r["build_type"],
                "geo_confidence": r["geo_confidence"],
                "delivery_status": r["delivery_status"],
                "infra_risk_category": r["infra_risk_category"],
                "bottleneck_priority_flag": r["bottleneck_priority_flag"],
            }
        })

    return {
        "type": "FeatureCollection",
        "total": len(features),
        "features": features,
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/hierarchy")
def get_hierarchy(
    level: str = Query("district", description="Level: district, project, block, gp, awc"),
    parent: Optional[str] = Query(None, description="Parent value to filter child level"),
):
    """
    Stepwise hierarchical navigation: district -> project -> block -> gp -> awc.
    One level at a time.
    """
    lvl = (level or "district").lower().strip()
    params = []

    if lvl in ("district", "districts"):
        sql = "SELECT DISTINCT district as name FROM awc WHERE district IS NOT NULL AND district != '' ORDER BY district"
        items = [r["name"] for r in query(sql)]
    elif lvl in ("project", "projects"):
        sql = "SELECT DISTINCT project as name FROM awc WHERE project IS NOT NULL AND project != ''"
        if parent:
            sql += " AND LOWER(district) = LOWER(?)"
            params.append(parent.strip())
        sql += " ORDER BY project"
        items = [r["name"] for r in query(sql, tuple(params))]
    elif lvl in ("block", "blocks", "mandal", "mandals"):
        sql = "SELECT DISTINCT block as name FROM awc WHERE block IS NOT NULL AND block != ''"
        if parent:
            sql += " AND (LOWER(project) = LOWER(?) OR LOWER(district) = LOWER(?))"
            params.extend([parent.strip(), parent.strip()])
        sql += " ORDER BY block"
        items = [r["name"] for r in query(sql, tuple(params))]
    elif lvl in ("gp", "gram_panchayat"):
        sql = "SELECT DISTINCT gram_panchayat as name FROM awc WHERE gram_panchayat IS NOT NULL AND gram_panchayat != ''"
        if parent:
            sql += " AND (LOWER(block) = LOWER(?) OR LOWER(project) = LOWER(?))"
            params.extend([parent.strip(), parent.strip()])
        sql += " ORDER BY gram_panchayat"
        items = [r["name"] for r in query(sql, tuple(params))]
    elif lvl in ("awc", "awcs"):
        sql = "SELECT awc_id, awc_name, total_beneficiaries FROM awc WHERE 1=1"
        if parent:
            sql += " AND (LOWER(gram_panchayat) = LOWER(?) OR LOWER(block) = LOWER(?))"
            params.extend([parent.strip(), parent.strip()])
        sql += " ORDER BY awc_name LIMIT 500"
        items = query(sql, tuple(params))
    else:
        raise HTTPException(status_code=400, detail=f"Invalid level '{level}'. Choose district, project, block, gp, or awc.")

    return {
        "level": lvl,
        "parent": parent,
        "total": len(items),
        "items": items,
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/awc/{awc_id}")
def get_awc_detail(awc_id: str):
    """
    Return full record for a single AWC by ID, plus its BS kit and Egg inventory records.
    """
    awc_rows = query("SELECT * FROM awc WHERE awc_id = ?", (str(awc_id).strip(),))
    if not awc_rows:
        # Fall back to awc_master
        awc_rows = query("SELECT * FROM awc_master WHERE AWCID = ?", (str(awc_id).strip(),))
        if not awc_rows:
            raise HTTPException(status_code=404, detail=f"AWC {awc_id} not found in database")

    record = awc_rows[0]
    bskit_rows = query("SELECT * FROM commodity_bskit WHERE AWCID = ?", (str(awc_id).strip(),))
    egg_rows = query("SELECT * FROM commodity_eggs WHERE AWCID = ?", (str(awc_id).strip(),))

    return {
        "awc": record,
        "bskit": bskit_rows,
        "eggs": egg_rows,
        "data_sources": DEFAULT_DATA_SOURCES,
    }


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# 1. AWC MASTER DIRECTORY (Sample / original)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.get("/awc-master")
def get_awc_master(
    district: Optional[str] = None,
    project_name: Optional[str] = Query(None, alias="project"),
    sector: Optional[str] = None,
    awcid: Optional[str] = None,
    limit: int = Query(100, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    """Return AWC master records with optional filtering by District, Project, Sector, or AWCID."""
    sql = "SELECT * FROM awc_master WHERE 1=1"
    params = []

    if district:
        sql += " AND LOWER(District) = LOWER(?)"
        params.append(district)
    if project_name:
        sql += " AND LOWER(ProjectName) = LOWER(?)"
        params.append(project_name)
    if sector:
        sql += " AND LOWER(Sector) = LOWER(?)"
        params.append(sector)
    if awcid:
        sql += " AND AWCID = ?"
        params.append(awcid)

    count_sql = sql.replace("SELECT *", "SELECT COUNT(*) as cnt", 1)
    total = query(count_sql, tuple(params))[0]["cnt"]

    sql += " ORDER BY AWCID LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    rows = query(sql, tuple(params))
    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "data": rows,
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/awc-master/districts")
def list_districts():
    """Return distinct districts from AWC master data."""
    rows = query("SELECT DISTINCT DistrictID, District FROM awc_master ORDER BY District")
    return {"districts": rows, "data_sources": DEFAULT_DATA_SOURCES}


@router.get("/awc-master/projects")
def list_projects(district: Optional[str] = None):
    """Return distinct projects, optionally filtered by district."""
    sql = "SELECT DISTINCT ProjectID, ProjectName, DistrictID, District FROM awc_master"
    params = []
    if district:
        sql += " WHERE LOWER(District) = LOWER(?)"
        params.append(district)
    sql += " ORDER BY ProjectName"
    return {"projects": query(sql, tuple(params)), "data_sources": DEFAULT_DATA_SOURCES}


@router.get("/awc-master/sectors")
def list_sectors(district: Optional[str] = None, project: Optional[str] = None):
    """Return distinct sectors, optionally filtered by district and/or project."""
    sql = "SELECT DISTINCT SectorID, Sector, ProjectID, ProjectName, DistrictID, District FROM awc_master WHERE 1=1"
    params = []
    if district:
        sql += " AND LOWER(District) = LOWER(?)"
        params.append(district)
    if project:
        sql += " AND LOWER(ProjectName) = LOWER(?)"
        params.append(project)
    sql += " ORDER BY Sector"
    return {"sectors": query(sql, tuple(params)), "data_sources": DEFAULT_DATA_SOURCES}


@router.get("/awc-master/{awcid}")
def get_awc_by_id(awcid: str):
    """Return a single AWC by its ID from awc_master."""
    rows = query("SELECT * FROM awc_master WHERE AWCID = ?", (str(awcid).strip(),))
    if not rows:
        raise HTTPException(status_code=404, detail=f"AWC {awcid} not found")
    res = dict(rows[0])
    res["data_sources"] = DEFAULT_DATA_SOURCES
    return res


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# 2. SUPPLIER & VEHICLE FLEET
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.get("/suppliers")
def get_suppliers(
    supplier_id: Optional[str] = Query(None, alias="supplier_id"),
    sector_id: Optional[str] = Query(None, alias="sector_id"),
    driver: Optional[str] = None,
    limit: int = Query(100, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    """Return supplier-vehicle-driver assignments with optional filters."""
    sql = "SELECT * FROM supplier_vehicle WHERE 1=1"
    params = []

    if supplier_id:
        sql += " AND SupplierID = ?"
        params.append(supplier_id)
    if sector_id:
        sql += " AND SectorID = ?"
        params.append(sector_id)
    if driver:
        sql += " AND LOWER(DriverName) LIKE LOWER(?)"
        params.append(f"%{driver}%")

    count_sql = sql.replace("SELECT *", "SELECT COUNT(*) as cnt", 1)
    total = query(count_sql, tuple(params))[0]["cnt"]

    sql += " ORDER BY SupplierID, SectorID LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "data": query(sql, tuple(params)),
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/suppliers/summary")
def supplier_summary():
    """Return per-supplier summary: unique sectors, vehicles, drivers."""
    rows = query("""
        SELECT
            SupplierID,
            SupplierName,
            COUNT(DISTINCT SectorID) as sectors_covered,
            COUNT(DISTINCT VehicleNumber) as vehicles,
            COUNT(DISTINCT DriverName) as drivers
        FROM supplier_vehicle
        GROUP BY SupplierID, SupplierName
        ORDER BY sectors_covered DESC
    """)
    return {"suppliers": rows, "data_sources": DEFAULT_DATA_SOURCES}


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# 3. COMMODITY INVENTORY — BS KITS (Non-Perishables)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.get("/inventory/bskit")
def get_bskit_inventory(
    awcid: Optional[str] = None,
    supplier_id: Optional[str] = Query(None, alias="supplier_id"),
    month_year: Optional[str] = Query(None, alias="month_year"),
    delay_only: bool = Query(False, description="Return only transit-delay-flagged rows"),
    delivery_status: Optional[str] = Query(None, description="Filter by delivery_status"),
    limit: int = Query(100, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    """Return BS Kit inventory log with cleaned datetimes, transit delay flags, and delivery_status."""
    sql = "SELECT * FROM commodity_bskit WHERE 1=1"
    params = []

    if awcid:
        sql += " AND AWCID = ?"
        params.append(str(awcid).strip())
    if supplier_id:
        sql += " AND SupplierID = ?"
        params.append(supplier_id)
    if month_year:
        sql += " AND MonthYear = ?"
        params.append(month_year)
    if delay_only:
        sql += " AND transit_delay_flag = 1"
    if delivery_status:
        sql += " AND UPPER(delivery_status) = UPPER(?)"
        params.append(delivery_status.strip())

    count_sql = sql.replace("SELECT *", "SELECT COUNT(*) as cnt", 1)
    total = query(count_sql, tuple(params))[0]["cnt"]

    sql += " ORDER BY AWCID LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "data": query(sql, tuple(params)),
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/inventory/bskit/anomalies")
def get_bskit_anomalies():
    """
    Return all delivery anomalies: UNCONFIRMED, RECEIPT_ZERO_QTY, and SHORT_RECEIPT.
    Also covers transit delay flags.
    """
    rows = query("""
        SELECT b.AWCID, b.ItemType, b.IndentQty, b.DispatchQty, b.dispatch_dt,
               b.ReceivedQty, b.receipt_dt, b.transit_delay_flag, b.transit_duration_days,
               b.delivery_status, b.SupplierID, b.SupplierName, b.MonthYear,
               m.AWCName, m.Sector, m.District
        FROM commodity_bskit b
        LEFT JOIN awc_master m ON b.AWCID = m.AWCID
        WHERE b.delivery_status IN ('UNCONFIRMED', 'RECEIPT_ZERO_QTY', 'SHORT_RECEIPT')
           OR b.transit_delay_flag = 1
        ORDER BY b.AWCID
    """)
    return {
        "anomaly_type": "delivery_anomalies",
        "description": "Anomalies in BS Kit delivery: unconfirmed receipts, zero receipts, and short receipts",
        "total_anomalies": len(rows),
        "data": rows,
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/inventory/bskit/summary")
def bskit_summary():
    """Return aggregate BS Kit supply summary."""
    rows = query("""
        SELECT
            COUNT(*) as total_records,
            SUM(CAST(IndentQty AS INTEGER)) as total_indent,
            SUM(CAST(DispatchQty AS INTEGER)) as total_dispatched,
            SUM(CASE WHEN ReceivedQty != '' AND ReceivedQty != '--' THEN CAST(ReceivedQty AS INTEGER) ELSE 0 END) as total_received,
            SUM(CASE WHEN transit_delay_flag = 1 THEN 1 ELSE 0 END) as unconfirmed_count,
            SUM(CASE WHEN delivery_status = 'RECEIPT_ZERO_QTY' THEN 1 ELSE 0 END) as zero_receipt_count,
            SUM(CASE WHEN delivery_status = 'SHORT_RECEIPT' THEN 1 ELSE 0 END) as short_receipt_count,
            ROUND(100.0 * SUM(CASE WHEN transit_delay_flag = 1 THEN 1 ELSE 0 END) / COUNT(*), 1) as delay_pct
        FROM commodity_bskit
    """)
    res = dict(rows[0]) if rows else {}
    res["data_sources"] = DEFAULT_DATA_SOURCES
    return res


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# 4. COMMODITY INVENTORY — EGGS (Perishables)
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.get("/inventory/eggs")
def get_eggs_inventory(
    awcid: Optional[str] = None,
    risk_flag: Optional[str] = Query(None, description="Filter by StockoutRiskFlag"),
    limit: int = Query(100, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    """Return eggs (perishable) inventory with cold-chain risk flags and spoilage metrics."""
    sql = "SELECT * FROM commodity_eggs WHERE 1=1"
    params = []

    if awcid:
        sql += " AND AWCID = ?"
        params.append(str(awcid).strip())
    if risk_flag:
        sql += " AND StockoutRiskFlag = ?"
        params.append(risk_flag.upper())

    count_sql = sql.replace("SELECT *", "SELECT COUNT(*) as cnt", 1)
    total = query(count_sql, tuple(params))[0]["cnt"]

    sql += " ORDER BY AWCID LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "parser_status": "active",
        "data": query(sql, tuple(params)),
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/inventory/eggs/summary")
def get_eggs_summary():
    """Return aggregate perishable egg inventory analytics."""
    rows = query("""
        SELECT
            COUNT(*) as total_batches,
            SUM(CAST(AllocationQty AS REAL)) as total_allocated,
            SUM(CAST(DispatchQty AS REAL)) as total_dispatched,
            SUM(CASE WHEN ReceivedQty != '' AND ReceivedQty != '--' THEN CAST(ReceivedQty AS REAL) ELSE 0 END) as total_delivered,
            SUM(CAST(SpoiledQty AS REAL)) as total_spoiled,
            ROUND(AVG(CAST(SpoilageRatePct AS REAL)), 2) as avg_spoilage_rate_pct,
            SUM(CASE WHEN ColdChainBreak = 'True' THEN 1 ELSE 0 END) as cold_chain_breaches,
            SUM(CASE WHEN transit_delay_flag = 1 THEN 1 ELSE 0 END) as in_transit_delays,
            SUM(CASE WHEN StockoutRiskFlag LIKE 'CRITICAL%' THEN 1 ELSE 0 END) as critical_risks
        FROM commodity_eggs
    """)
    res = dict(rows[0]) if rows else {}
    res["data_sources"] = DEFAULT_DATA_SOURCES
    return res


@router.post("/inventory/eggs/ingest-raw")
def ingest_raw_eggs(payload: Dict[str, Any] = Body(...)):
    """
    Ingest, clean, and validate raw egg inventory records.
    Parses with db.egg_parser, stores in SQLite commodity_eggs, and persists to CSV.
    """
    raw_data = payload.get("raw_csv") or payload.get("records")
    if not raw_data:
        raise HTTPException(status_code=400, detail="Missing 'raw_csv' or 'records' in payload")

    df_cleaned = parse_egg_records(raw_data)
    if df_cleaned.empty:
        raise HTTPException(status_code=422, detail="Failed to parse any valid egg records from payload")

    save_path = os.path.join(DATA_DIR, "commodity_inventory_eggs.csv.gz")
    df_cleaned.to_csv(save_path, index=False)

    conn = get_db()
    df_cleaned.to_sql("commodity_eggs", conn, if_exists="replace", index=False)

    return {
        "status": "success",
        "ingested_count": len(df_cleaned),
        "critical_risks": int((df_cleaned["StockoutRiskFlag"].str.startswith("CRITICAL")).sum()),
        "cold_chain_breaches": int((df_cleaned["ColdChainBreak"] == "True").sum()),
        "sample": df_cleaned.head(3).to_dict(orient="records"),
        "data_sources": DEFAULT_DATA_SOURCES,
    }


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# 5. JOINED / UNIFIED VIEWS
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.get("/unified/bskit")
def get_unified_bskit(
    district: Optional[str] = None,
    sector: Optional[str] = None,
    awcid: Optional[str] = None,
    delay_only: bool = Query(False),
    limit: int = Query(200, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    """
    Unified BS Kit view: joins commodity_bskit + awc_master + supplier_vehicle.
    """
    sql = "SELECT * FROM vw_bskit_full WHERE 1=1"
    params = []

    if district:
        sql += " AND LOWER(District) = LOWER(?)"
        params.append(district)
    if sector:
        sql += " AND LOWER(Sector) = LOWER(?)"
        params.append(sector)
    if awcid:
        sql += " AND AWCID = ?"
        params.append(str(awcid).strip())
    if delay_only:
        sql += " AND transit_delay_flag = 1"

    count_sql = sql.replace("SELECT *", "SELECT COUNT(*) as cnt", 1)
    total = query(count_sql, tuple(params))[0]["cnt"]

    sql += " ORDER BY AWCID LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "data": query(sql, tuple(params)),
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/unified/eggs")
def get_unified_eggs(
    district: Optional[str] = None,
    sector: Optional[str] = None,
    awcid: Optional[str] = None,
    risk_flag: Optional[str] = None,
    limit: int = Query(200, ge=1, le=5000),
    offset: int = Query(0, ge=0),
):
    """
    Unified Eggs Perishable view: joins commodity_eggs + awc_master + supplier_vehicle.
    """
    sql = "SELECT * FROM vw_eggs_full WHERE 1=1"
    params = []

    if district:
        sql += " AND LOWER(District) = LOWER(?)"
        params.append(district)
    if sector:
        sql += " AND LOWER(Sector) = LOWER(?)"
        params.append(sector)
    if awcid:
        sql += " AND AWCID = ?"
        params.append(str(awcid).strip())
    if risk_flag:
        sql += " AND StockoutRiskFlag = ?"
        params.append(risk_flag.upper())

    count_sql = sql.replace("SELECT *", "SELECT COUNT(*) as cnt", 1)
    total = query(count_sql, tuple(params))[0]["cnt"]

    sql += " ORDER BY AWCID LIMIT ? OFFSET ?"
    params.extend([limit, offset])

    return {
        "total": total,
        "limit": limit,
        "offset": offset,
        "data": query(sql, tuple(params)),
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.get("/unified/transit-delays")
def get_transit_delays(district: Optional[str] = None):
    """Return transit delay analytics grouped by District and Sector."""
    sql = """
        SELECT
            District,
            Sector,
            COUNT(*) as total_shipments,
            SUM(CASE WHEN transit_delay_flag = 1 THEN 1 ELSE 0 END) as delayed,
            ROUND(100.0 * SUM(CASE WHEN transit_delay_flag = 1 THEN 1 ELSE 0 END) / COUNT(*), 1) as delay_pct,
            ROUND(AVG(CASE WHEN transit_duration_days IS NOT NULL THEN transit_duration_days END), 2) as avg_transit_days
        FROM vw_bskit_full
    """
    params = []
    if district:
        sql += " WHERE LOWER(District) = LOWER(?)"
        params.append(district)
    sql += " GROUP BY District, Sector ORDER BY delay_pct DESC"
    return {"transit_delays_by_sector": query(sql, tuple(params)), "data_sources": DEFAULT_DATA_SOURCES}


@router.get("/unified/awc-geo")
def get_awc_geo(district: Optional[str] = None, limit: int = Query(5000, ge=1, le=60000)):
    """One row per AWC with a location: its latest month's BS-kit and egg dispatch and receipt."""
    sql = """
        WITH last AS (SELECT MAX(CAST(SUBSTR(CAST(MonthYear AS TEXT), -4) AS INTEGER) * 100
                                 + CAST(SUBSTR(CAST(MonthYear AS TEXT), 1, LENGTH(CAST(MonthYear AS TEXT)) - 4) AS INTEGER)) AS ym
                      FROM commodity_bskit),
        lastmy AS (SELECT CAST(ym % 100 AS TEXT) || CAST(ym / 100 AS TEXT) AS my FROM last),
        b AS (SELECT AWCID, SUM(DispatchQty) AS bskit_dispatch, SUM(ReceivedQty) AS bskit_received,
                     MAX(delivery_status) AS bskit_delivery_status, MAX(transit_delay_flag) AS bskit_delayed
              FROM commodity_bskit WHERE CAST(MonthYear AS TEXT) = (SELECT my FROM lastmy) GROUP BY AWCID),
        e AS (SELECT AWCID, SUM(DispatchQty) AS eggs_dispatch, SUM(ReceivedQty) AS eggs_received
              FROM commodity_eggs WHERE CAST(MonthYear AS TEXT) = (SELECT my FROM lastmy) GROUP BY AWCID)
        SELECT m.AWCID, m.AWCName, m.Lat, m.Long, m.Sector, m.ProjectName, m.District,
               b.bskit_dispatch, b.bskit_received, b.bskit_delayed, b.bskit_delivery_status,
               e.eggs_dispatch, e.eggs_received
        FROM awc_master m
        LEFT JOIN b ON b.AWCID = m.AWCID
        LEFT JOIN e ON e.AWCID = m.AWCID
        WHERE m.Lat IS NOT NULL AND m.Long IS NOT NULL AND m.Lat != ''
    """
    params = []
    if district:
        sql += " AND LOWER(m.District) = LOWER(?)"
        params.append(district)
    sql += " ORDER BY m.AWCID LIMIT ?"
    params.append(limit)
    month = query("SELECT MAX(CAST(SUBSTR(CAST(MonthYear AS TEXT), -4) AS INTEGER) * 100 + CAST(SUBSTR(CAST(MonthYear AS TEXT), 1, LENGTH(CAST(MonthYear AS TEXT)) - 4) AS INTEGER)) AS ym FROM commodity_bskit")[0]["ym"]
    return {"awc_locations": query(sql, tuple(params)), "month": f"{month // 100}-{month % 100:02d}" if month else None,
            "data_sources": DEFAULT_DATA_SOURCES}


# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
# 6. DB SCHEMA & MANAGEMENT
# ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

@router.get("/schema")
def get_schema():
    """Return the database relational schema: tables, views, columns, row counts, and relationships."""
    tables = query("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    schema = {}
    for t in tables:
        name = t["name"]
        cols = query(f"PRAGMA table_info({name})")
        count = query(f"SELECT COUNT(*) as cnt FROM {name}")[0]["cnt"]
        schema[name] = {
            "columns": [{"name": c["name"], "type": c["type"]} for c in cols],
            "row_count": count,
        }

    views = query("SELECT name, sql FROM sqlite_master WHERE type='view'")

    return {
        "tables": schema,
        "views": [{"name": v["name"], "sql": v["sql"]} for v in views],
        "relationships": {
            "commodity_bskit.AWCID": "→ awc_master.AWCID / awc.awc_id (Foreign Key)",
            "commodity_eggs.AWCID": "→ awc_master.AWCID / awc.awc_id (Foreign Key)",
            "commodity_bskit.SupplierID": "→ supplier_vehicle.SupplierID (Foreign Key)",
            "commodity_eggs.SupplierID": "→ supplier_vehicle.SupplierID (Foreign Key)",
            "supplier_vehicle.SectorID": "→ awc_master.SectorID (Administrative bridge)",
        },
        "data_sources": DEFAULT_DATA_SOURCES,
    }


@router.post("/refresh")
def refresh_data():
    """Hot-reload all CSV datasets and rebuild the file database."""
    result = refresh_db()
    return {"message": "Database refreshed from CSV sources", "data_sources": DEFAULT_DATA_SOURCES, **result}
