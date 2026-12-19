"""
db/build.py — Database Builder for LastMile AI POC
===================================================
Constructs or rebuilds the file-backed SQLite database at data/lastmile.db.
Usage:
    python -m db.build
"""

import os
import sqlite3
import numpy as np
import pandas as pd
from db.config import INCLUDE_UNVERIFIED_SUPPLIER_ROWS
from db.egg_parser import parse_egg_records

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# LASTMILE_DATA_DIR lets a deployment keep data on its own volume (and tests use a copy).
DATA_DIR = os.environ.get("LASTMILE_DATA_DIR") or os.path.join(BASE_DIR, "data")
DB_FILE = os.path.join(DATA_DIR, "lastmile.db")

EPOCH_SENTINEL = "--"

# Bump when the build logic changes; db.engine rebuilds an older database on start-up.
BUILD_VERSION = 6

# The awc table is built from the department's AWC master alone. Fields the master does not
# hold (beneficiary counts, building and infrastructure survey, mandal / gram panchayat,
# remoteness) are kept as empty (NULL) columns so the screens can say the data is not shared yet.
NOT_IN_DEPARTMENT_DATA = [
    "district_2025", "block", "gram_panchayat", "geo_disagreement_km",
    "pw_count", "lm_count", "child_6m_3_count", "child_3y_6_count", "total_beneficiaries",
    "beneficiary_demand_score", "estimated_monthly_ration_kg", "demand_density_tier", "build_type", "compound_wall",
    "electricity", "drinking_water", "toilet", "infra_risk_score", "infra_risk_category",
    "storage_spoilage_pilferage_risk", "supply_chain_bottleneck_score", "bottleneck_priority_flag",
    "mandal_distance_km", "transit_cluster_id", "in_layer0", "in_layer6",
]
# A department GPS point this far from the middle of its sector's other AWCs is rated "low".
SECTOR_OUTLIER_KM = 15

# The department's logs are written by db/official_data.py; older plain .csv copies still load.
BSKIT_FILES = ["commodity_inventory_bskit.csv.gz", "commodity_inventory_bskit.csv"]
EGG_FILES = ["commodity_inventory_eggs.csv.gz", "commodity_inventory_eggs.csv"]


def first_existing(names: list[str]) -> str | None:
    for n in names:
        p = os.path.join(DATA_DIR, n)
        if os.path.exists(p):
            return p
    return None


def delivery_frame(df: pd.DataFrame, indent_col: str) -> pd.DataFrame:
    """Vectorised flag_transit_delay for a whole kit or egg log (same rules, row for row)."""
    out = df.copy()
    num = lambda c: pd.to_numeric(out[c], errors="coerce").fillna(0).astype(int)  # noqa: E731
    indent, dispatch, received = num(indent_col), num("DispatchQty"), num("ReceivedQty")
    receipt = out["ReceiptDateEpochMs"].astype(str).str.strip()
    no_receipt = receipt.isin(["", EPOCH_SENTINEL, "nan", "NaN", "None", "null"])
    d_ms = pd.to_numeric(out["DispatchDateEpochMs"], errors="coerce")
    r_ms = pd.to_numeric(receipt.where(~no_receipt), errors="coerce")
    iso = lambda ms: pd.to_datetime(ms, unit="ms", utc=True).dt.tz_convert("Asia/Kolkata").map(  # noqa: E731
        lambda t: t.isoformat() if pd.notna(t) else None)
    out["transit_delay_flag"] = (no_receipt & (dispatch > 0)).astype(int)
    out["transit_duration_days"] = ((r_ms - d_ms) / 86_400_000).round(2)
    out["dispatch_dt"], out["receipt_dt"] = iso(d_ms), iso(r_ms)
    out["delivery_status"] = np.select(
        [(indent == 0) & (dispatch == 0), (dispatch > 0) & no_receipt, ~no_receipt & (received == 0), received < dispatch],
        ["NO_INDENT", "UNCONFIRMED", "RECEIPT_ZERO_QTY", "SHORT_RECEIPT"], "DELIVERED")
    out[indent_col], out["DispatchQty"], out["ReceivedQty"] = indent, dispatch, received
    return out


def epoch_ms_to_datetime(val) -> str | None:
    """Convert epoch milliseconds to ISO-8601 string in Asia/Kolkata timezone."""
    if val is None:
        return None
    s = str(val).strip()
    if s in ("", EPOCH_SENTINEL, "nan", "NaN", "None"):
        return None
    try:
        ts_ms = float(s)
        return pd.Timestamp(ts_ms, unit="ms", tz="Asia/Kolkata").isoformat()
    except (ValueError, TypeError):
        return None


def compute_delivery_status(indent_qty, dispatch_qty, received_qty, receipt_date_epoch_ms) -> str:
    """
    Compute delivery status:
      indent 0 and dispatch 0 -> NO_INDENT
      dispatched, no receipt date -> UNCONFIRMED
      receipt date present, received 0 -> RECEIPT_ZERO_QTY
      received < dispatched -> SHORT_RECEIPT
      equal -> DELIVERED
    """
    try:
        indent = int(float(str(indent_qty).strip() or 0))
    except (ValueError, TypeError):
        indent = 0
    try:
        dispatch = int(float(str(dispatch_qty).strip() or 0))
    except (ValueError, TypeError):
        dispatch = 0
    try:
        received = int(float(str(received_qty).strip() or 0))
    except (ValueError, TypeError):
        received = 0

    receipt_str = str(receipt_date_epoch_ms).strip()
    has_receipt_date = receipt_str not in ("", EPOCH_SENTINEL, "nan", "NaN", "None", "null")

    if indent == 0 and dispatch == 0:
        return "NO_INDENT"
    if dispatch > 0 and not has_receipt_date:
        return "UNCONFIRMED"
    if has_receipt_date and received == 0:
        return "RECEIPT_ZERO_QTY"
    if received < dispatch:
        return "SHORT_RECEIPT"
    return "DELIVERED"


def flag_transit_delay(row: dict) -> dict:
    """Flag rows where ReceivedQty / ReceiptDate is unconfirmed and compute delivery_status."""
    receipt = str(row.get("ReceiptDateEpochMs", "")).strip()
    dispatch = str(row.get("DispatchDateEpochMs", "")).strip()
    try:
        dispatch_qty = int(float(str(row.get("DispatchQty", 0) or 0)))
    except (ValueError, TypeError):
        dispatch_qty = 0
    try:
        received_qty = int(float(str(row.get("ReceivedQty", 0) or 0)))
    except (ValueError, TypeError):
        received_qty = 0
    try:
        indent_qty = int(float(str(row.get("IndentQty", 0) or 0)))
    except (ValueError, TypeError):
        indent_qty = 0

    is_unconfirmed = receipt in ("", EPOCH_SENTINEL, "nan", "NaN", "None", "--")
    row["transit_delay_flag"] = 1 if (is_unconfirmed and dispatch_qty > 0) else 0

    try:
        d_ms = float(dispatch)
        r_ms = float(receipt)
        row["transit_duration_days"] = round((r_ms - d_ms) / 86_400_000, 2)
    except (ValueError, TypeError):
        row["transit_duration_days"] = None

    row["dispatch_dt"] = epoch_ms_to_datetime(dispatch)
    row["receipt_dt"] = epoch_ms_to_datetime(receipt)
    row["delivery_status"] = compute_delivery_status(indent_qty, dispatch_qty, received_qty, receipt)
    row["IndentQty"] = indent_qty
    row["DispatchQty"] = dispatch_qty
    row["ReceivedQty"] = received_qty

    return row


def build(db_path: str = DB_FILE, verbose: bool = True) -> str:
    """Rebuild the SQLite database file from CSV data files."""
    if verbose:
        print(f"Building database at {db_path}...")

    # If file exists, remove it or overwrite
    temp_db_path = db_path + ".tmp"
    if os.path.exists(temp_db_path):
        os.remove(temp_db_path)

    conn = sqlite3.connect(temp_db_path)
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA synchronous=NORMAL")

    # 1. awc_master
    awc_master_path = os.path.join(DATA_DIR, "awc_master.csv")
    awc_master_df = pd.read_csv(awc_master_path, dtype=str).fillna("")
    awc_master_df["AWCID"] = awc_master_df["AWCID"].str.strip()
    awc_master_df["ProjectID"] = awc_master_df["ProjectID"].str.strip()
    awc_master_df["SectorID"] = awc_master_df["SectorID"].str.strip()
    awc_master_df["DistrictID"] = awc_master_df["DistrictID"].str.strip()
    awc_master_df["Lat"] = pd.to_numeric(awc_master_df["Lat"], errors="coerce")
    awc_master_df["Long"] = pd.to_numeric(awc_master_df["Long"], errors="coerce")
    awc_master_df["Lat_raw"] = pd.to_numeric(awc_master_df["Lat_raw"], errors="coerce")
    awc_master_df["Long_raw"] = pd.to_numeric(awc_master_df["Long_raw"], errors="coerce")
    awc_master_df.to_sql("awc_master", conn, if_exists="replace", index=False)
    if verbose:
        print(f"  Loaded awc_master: {len(awc_master_df)} rows")

    # 2. supplier_vehicle
    sv_path = os.path.join(DATA_DIR, "supplier_vehicle.csv")
    sv_df = pd.read_csv(sv_path, dtype=str).fillna("")
    sv_df["SupplierID"] = sv_df["SupplierID"].str.strip()
    sv_df["SectorID"] = sv_df["SectorID"].str.strip()
    sv_df.to_sql("supplier_vehicle", conn, if_exists="replace", index=False)
    if verbose:
        print(f"  Loaded supplier_vehicle: {len(sv_df)} rows")

    # 3. commodity_bskit
    bskit_df = pd.read_csv(first_existing(BSKIT_FILES), dtype=str).fillna("")
    bskit_df["AWCID"] = bskit_df["AWCID"].str.strip()
    bskit_df["SupplierID"] = bskit_df["SupplierID"].str.strip()
    bskit_clean = delivery_frame(bskit_df, "IndentQty")
    bskit_clean.to_sql("commodity_bskit", conn, if_exists="replace", index=False)
    if verbose:
        print(f"  Loaded commodity_bskit: {len(bskit_clean)} rows")

    # 4. commodity_eggs: the department's egg log (phases 1-4), or a file in another
    #    layout, which db.egg_parser maps to the same columns.
    raw_egg_df = pd.read_csv(first_existing(EGG_FILES), dtype=str).fillna("")
    if {"Phase", "AllocationQty", "DispatchDateEpochMs"} <= set(raw_egg_df.columns):
        egg_clean = delivery_frame(raw_egg_df, "AllocationQty")
        hrs = (egg_clean["transit_duration_days"] * 24).round(1)
        egg_clean["TransitDurationHrs"] = hrs
        # Spoilage and cold-chain are not recorded by the department: stored as unknown.
        egg_clean["SpoiledQty"], egg_clean["SpoilageRatePct"], egg_clean["ColdChainBreak"] = None, None, None
        egg_clean["StockoutRiskFlag"] = egg_clean["delivery_status"].map({
            "UNCONFIRMED": "CRITICAL_TRANSIT_DELAY", "RECEIPT_ZERO_QTY": "SHORTAGE_RISK",
            "SHORT_RECEIPT": "SHORTAGE_RISK"}).fillna("NORMAL")
        egg_clean["RiskReason"] = egg_clean["delivery_status"].map({
            "UNCONFIRMED": "Dispatched, no receipt recorded at the AWC.",
            "RECEIPT_ZERO_QTY": "Receipt recorded with zero eggs.",
            "SHORT_RECEIPT": "Fewer eggs received than dispatched.",
            "NO_INDENT": "No indent or dispatch this phase."}).fillna("Received in full.")
    else:
        egg_clean = parse_egg_records(raw_egg_df)
        for col in ["AllocationQty", "DispatchQty", "ReceivedQty", "SpoiledQty"]:
            if col in egg_clean.columns:
                egg_clean[col] = pd.to_numeric(egg_clean[col], errors="coerce").fillna(0).astype(int)
        for col in ["SpoilageRatePct", "TransitDurationHrs"]:
            if col in egg_clean.columns:
                egg_clean[col] = pd.to_numeric(egg_clean[col], errors="coerce")
    egg_clean["AWCID"] = egg_clean["AWCID"].astype(str).str.strip()
    egg_clean["SupplierID"] = egg_clean["SupplierID"].astype(str).str.strip()
    if "Phase" not in egg_clean.columns:
        egg_clean["Phase"] = "1"
    if "data_source" not in egg_clean.columns:
        egg_clean["data_source"] = "department"
    egg_clean.to_sql("commodity_eggs", conn, if_exists="replace", index=False)
    if verbose:
        print(f"  Loaded commodity_eggs: {len(egg_clean)} rows")

    # 5. awc: every AWC in the department's master with its own GPS point. A point far from the
    #    rest of its sector is rated "low"; centres with no point are "missing".
    m = awc_master_df.drop_duplicates("AWCID")
    awc_df = pd.DataFrame({
        "awc_id": m["AWCID"].values, "awc_name": m["AWCName"].values, "district": m["District"].values,
        "district_26": m["District"].values, "project": m["ProjectName"].values,
        "sector_id": m["SectorID"].values, "sector_name": m["Sector"].values,
        "lat": pd.to_numeric(m["Lat"], errors="coerce").values, "lon": pd.to_numeric(m["Long"], errors="coerce").values,
    })
    has_point = awc_df["lat"].notna() & awc_df["lon"].notna()
    mid = awc_df.groupby("sector_id")[["lat", "lon"]].transform("median")
    r = np.radians
    off_km = 2 * 6371.0 * np.arcsin(np.sqrt(
        np.sin(r(awc_df["lat"] - mid["lat"]) / 2) ** 2
        + np.cos(r(awc_df["lat"])) * np.cos(r(mid["lat"])) * np.sin(r(awc_df["lon"] - mid["lon"]) / 2) ** 2))
    awc_df["sector_offset_km"] = off_km.round(2)
    awc_df["geo_source"] = np.where(has_point, "department", None)
    awc_df["geo_confidence"] = np.where(~has_point, "missing", np.where(off_km > SECTOR_OUTLIER_KM, "low", "department"))
    awc_df["data_source"] = "department"
    for c in NOT_IN_DEPARTMENT_DATA:
        awc_df[c] = None
    awc_final = awc_df
    awc_final.to_sql("awc", conn, if_exists="replace", index=False)
    if verbose:
        print(f"  Loaded awc: {len(awc_final)} rows")

    # 6. Indexes
    conn.execute("CREATE INDEX IF NOT EXISTS idx_awc_district ON awc(district)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_awc_project ON awc(project)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_awc_block ON awc(block)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_awc_gp ON awc(gram_panchayat)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_awc_sectorid ON awc(sector_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_awc_master_sectorid ON awc_master(SectorID)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_bskit_awcid ON commodity_bskit(AWCID)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_bskit_supplier ON commodity_bskit(SupplierID)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_egg_awcid ON commodity_eggs(AWCID)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_sv_sectorid ON supplier_vehicle(SectorID)")

    # 7. Views
    unverified_clause = "WHERE data_source != 'unverified'" if not INCLUDE_UNVERIFIED_SUPPLIER_ROWS else ""
    # One driver and vehicle per supplier, sector and supply line, so the views keep one row
    # per delivery (the supplier file lists some combinations more than once).
    sv_one_row = f"""(SELECT SupplierID, SectorID, SupplyItem, MIN(DriverName) AS DriverName,
                             MIN(VehicleNumber) AS VehicleNumber
                      FROM supplier_vehicle {unverified_clause}
                      GROUP BY SupplierID, SectorID, SupplyItem)"""

    conn.execute("DROP VIEW IF EXISTS vw_bskit_full")
    conn.execute(f"""
        CREATE VIEW vw_bskit_full AS
        SELECT
            b.AWCID,
            b.ItemType,
            b.IndentQty,
            b.DispatchQty,
            b.dispatch_dt,
            b.ReceivedQty,
            b.receipt_dt,
            b.transit_delay_flag,
            b.transit_duration_days,
            b.delivery_status,
            b.MonthYear,
            b.SupplierID,
            b.SupplierName,
            b.data_source,
            m.AWCName,
            m.Lat,
            m.Long,
            m.ProjectID,
            m.ProjectName,
            m.SectorID,
            m.Sector,
            m.DistrictID,
            m.District,
            sv.DriverName,
            sv.VehicleNumber
        FROM commodity_bskit b
        LEFT JOIN awc_master m ON b.AWCID = m.AWCID
        LEFT JOIN {sv_one_row} sv
            ON b.SupplierID = sv.SupplierID
            AND m.SectorID = sv.SectorID
            AND sv.SupplyItem = 'BS Kit'
    """)

    conn.execute("DROP VIEW IF EXISTS vw_eggs_full")
    conn.execute(f"""
        CREATE VIEW vw_eggs_full AS
        SELECT
            e.AWCID,
            e.ItemType,
            e.Phase,
            e.AllocationQty,
            e.DispatchQty,
            e.dispatch_dt,
            e.ReceivedQty,
            e.receipt_dt,
            e.SpoiledQty,
            e.SpoilageRatePct,
            e.ColdChainBreak,
            e.TransitDurationHrs,
            e.StockoutRiskFlag,
            e.RiskReason,
            e.transit_delay_flag,
            e.delivery_status,
            e.MonthYear,
            e.SupplierID,
            e.SupplierName,
            e.data_source,
            m.AWCName,
            m.Lat,
            m.Long,
            m.ProjectID,
            m.ProjectName,
            m.SectorID,
            m.Sector,
            m.DistrictID,
            m.District,
            sv.DriverName,
            sv.VehicleNumber
        FROM commodity_eggs e
        LEFT JOIN awc_master m ON e.AWCID = m.AWCID
        LEFT JOIN {sv_one_row} sv
            ON e.SupplierID = sv.SupplierID
            AND m.SectorID = sv.SectorID
            AND sv.SupplyItem = 'E' || COALESCE(e.Phase, '1')
    """)

    conn.commit()
    conn.execute("CREATE TABLE IF NOT EXISTS build_meta (key TEXT PRIMARY KEY, value TEXT)")
    conn.execute("INSERT OR REPLACE INTO build_meta (key, value) VALUES ('build_version', ?)", (str(BUILD_VERSION),))
    conn.commit()
    conn.close()

    # Move temp DB into final location atomically
    if os.path.exists(db_path):
        try:
            os.remove(db_path)
        except OSError:
            pass
    if os.path.exists(db_path):
        # On Windows, if file is held open by WAL, rename or overwrite
        import shutil
        shutil.copy2(temp_db_path, db_path)
        os.remove(temp_db_path)
    else:
        os.rename(temp_db_path, db_path)

    if verbose:
        print(f"Database build complete: {db_path} ({round(os.path.getsize(db_path)/(1024*1024), 2)} MB)")
    return db_path


if __name__ == "__main__":
    build()
