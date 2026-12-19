"""
db/egg_parser.py — Robust Ingestion Parser for AP Perishable Inventory (Eggs)
=============================================================================
Handles raw, messy, or semi-structured egg logistics logs that commonly fail
standard CSV parsers due to:
  - Header alias variations (e.g., 'Indent Qty' vs 'Allocation' vs 'Req_Qty')
  - Mixed date formats (Epoch ms, DD/MM/YYYY, YYYY-MM-DD, or '--' sentinels)
  - String numbers with commas or units (e.g., '1,200', '250 eggs', '10 trays')
  - Missing or corrupted cold-chain telemetry
  - Incomplete delivery receipts (transit blindness / unconfirmed receipts)

Computes Perishable Risk Intelligence:
  - Spoilage Rate % = (SpoiledQty / DispatchQty) * 100
  - Transit Duration (Hours & Days)
  - Cold Chain Status (Break flag if transit > 48h in tropical AP conditions)
  - High-frequency Perishable Stockout / Spoilage Risk Rating:
      * CRITICAL: Spoilage >= 20% OR transit > 72 hrs OR unconfirmed > 5 days
      * HIGH: Spoilage 10-20% OR transit > 48 hrs
      * MEDIUM: Transit 24-48 hrs OR minor variance
      * LOW / NORMAL: Delivery confirmed within 24h, zero/nominal spoilage
"""

import re
import math
from typing import List, Dict, Any, Optional
import pandas as pd

# Canonical column mapping aliases
HEADER_ALIASES = {
    "AWCID": ["awcid", "awc_id", "awc id", "anganwadi_id", "centre_id", "center_id", "centerid"],
    "ItemType": ["itemtype", "item_type", "commodity", "item", "supply_type"],
    "AllocationQty": ["allocationqty", "allocation", "indentqty", "indent_qty", "indent qty", "required", "indented"],
    "SupplierID": ["supplierid", "supplier_id", "supplier id", "vendor_id", "vendorid"],
    "SupplierName": ["suppliername", "supplier_name", "supplier name", "vendor", "agency"],
    "DispatchQty": ["dispatchqty", "dispatch_qty", "dispatch qty", "dispatched", "sent_qty"],
    "DispatchDateEpochMs": ["dispatchdateepochms", "dispatchdate", "dispatch_date", "dispatch date", "dispatch_dt", "dispatch_time"],
    "ReceivedQty": ["receivedqty", "received_qty", "received qty", "received", "delivered_qty"],
    "ReceiptDateEpochMs": ["receiptdateepochms", "receiptdate", "receipt_date", "receipt date", "receipt_dt", "delivery_date"],
    "SpoiledQty": ["spoiledqty", "spoiled_qty", "damaged_qty", "broken_eggs", "damaged", "spoilage", "wastage"],
    "ColdChainBreak": ["coldchainbreak", "cold_chain_break", "temp_excursion", "temp_breach", "coldchain"],
    "TransitDurationHrs": ["transitdurationhrs", "transit_duration_hrs", "transit_hours", "duration_hrs", "transit_time"],
    "StockoutRiskFlag": ["stockoutriskflag", "stockout_risk", "risk_flag", "risk_status", "status"],
    "MonthYear": ["monthyear", "month_year", "month", "period", "cycle"],
    "data_source": ["data_source", "datasource", "source"]
}

def clean_numeric(val: Any, default: float = 0.0) -> float:
    """Parse numeric strings stripping commas, units, whitespace."""
    if val is None or pd.isna(val):
        return default
    s = str(val).strip()
    if s in ("", "--", "NA", "null", "NaN", "None", "-"):
        return default
    # Remove text like 'eggs', 'trays', 'kg', commas
    cleaned = re.sub(r"[^\d.-]", "", s)
    try:
        return float(cleaned)
    except (ValueError, TypeError):
        return default

def parse_flexible_date(val: Any) -> tuple[Optional[int], Optional[str]]:
    """
    Parse date from Epoch ms or date string.
    Returns (epoch_ms, iso_datetime_str).
    """
    if val is None or pd.isna(val):
        return None, None
    s = str(val).strip()
    if s in ("", "--", "NA", "null", "NaN", "None", "-"):
        return None, None
    
    # Check if epoch ms (> 10 digits)
    if re.fullmatch(r"\d{10,14}", s):
        try:
            ts_ms = int(s)
            iso = pd.Timestamp(ts_ms, unit="ms", tz="Asia/Kolkata").isoformat()
            return ts_ms, iso
        except Exception:
            pass

    # Check if standard date string
    try:
        ts = pd.to_datetime(s, errors="coerce", dayfirst=True)
        if pd.notna(ts):
            ms = int(ts.timestamp() * 1000)
            return ms, ts.isoformat()
    except Exception:
        pass
    
    return None, None

def assess_egg_risk(
    dispatch_qty: float,
    received_qty: float,
    spoiled_qty: float,
    has_receipt: bool,
    transit_hrs: Optional[float],
    cold_chain_break: bool
) -> tuple[str, str]:
    """
    Evaluate egg consignment risk and provide clinical rationale.
    Returns (RiskFlag, AssessmentRationale)
    """
    if not has_receipt and dispatch_qty > 0:
        return "CRITICAL_TRANSIT_DELAY", "Consignment in-transit with no doorstep confirmation. High spoilage threat."

    spoilage_rate = (spoiled_qty / max(dispatch_qty, 1.0)) * 100.0

    if cold_chain_break or (transit_hrs is not None and transit_hrs > 72):
        return "CRITICAL_SPOILAGE", f"Cold-chain breach or transit > 72h ({transit_hrs:.1f}h). Extreme bacterial spoilage risk."
    
    if spoilage_rate >= 20.0:
        return "HIGH_SPOILAGE", f"Severe spoilage observed: {spoilage_rate:.1f}% wastage rate."

    if spoilage_rate >= 10.0 or (transit_hrs is not None and transit_hrs > 48):
        return "MEDIUM_RISK", f"Moderate risk: transit duration {transit_hrs if transit_hrs else 'N/A'}h or {spoilage_rate:.1f}% spoilage."

    if received_qty < dispatch_qty * 0.9:
        return "SHORTAGE_RISK", f"Delivery shortage of {dispatch_qty - received_qty:.0f} eggs detected."

    return "NORMAL", "Delivered within quality threshold and standard transit duration."

def parse_egg_records(raw_input: Any) -> pd.DataFrame:
    """
    Ingests raw DataFrame, CSV string, or list of dicts.
    Standardizes schema, performs enrichment, computes transit & spoilage analytics.
    """
    if isinstance(raw_input, str):
        import io
        try:
            # Try delimiter autodetection (comma, tab, semicolon, pipe)
            df = pd.read_csv(io.StringIO(raw_input), sep=None, engine="python", dtype=str)
        except Exception:
            df = pd.read_csv(io.StringIO(raw_input), dtype=str)
    elif isinstance(raw_input, list):
        df = pd.DataFrame(raw_input)
    elif isinstance(raw_input, pd.DataFrame):
        df = raw_input.copy()
    else:
        df = pd.DataFrame()

    if df.empty:
        return pd.DataFrame()

    # Map column names based on aliases
    col_mapping = {}
    lower_cols = {col.lower().strip().replace(" ", "_"): col for col in df.columns}
    raw_lower_cols = {col.lower().strip(): col for col in df.columns}

    for target_col, aliases in HEADER_ALIASES.items():
        found = False
        for alias in aliases:
            norm_alias = alias.lower().replace(" ", "_")
            if norm_alias in lower_cols:
                col_mapping[lower_cols[norm_alias]] = target_col
                found = True
                break
            if alias.lower() in raw_lower_cols:
                col_mapping[raw_lower_cols[alias.lower()]] = target_col
                found = True
                break

    df = df.rename(columns=col_mapping)

    # Process and build clean records
    cleaned_rows = []
    for _, row in df.iterrows():
        awcid = str(row.get("AWCID", "")).strip()
        if not awcid or awcid.lower() in ("nan", "none", ""):
            continue

        item_type = str(row.get("ItemType", "Eggs")).strip() or "Eggs"
        alloc_qty = clean_numeric(row.get("AllocationQty", 0))
        disp_qty = clean_numeric(row.get("DispatchQty", alloc_qty))
        supp_id = str(row.get("SupplierID", "S0001")).strip() or "S0001"
        supp_name = str(row.get("SupplierName", "AP Poultry Federation")).strip() or "AP Poultry Federation"

        # Dates
        disp_epoch, disp_dt = parse_flexible_date(row.get("DispatchDateEpochMs"))
        rec_epoch, rec_dt = parse_flexible_date(row.get("ReceiptDateEpochMs"))

        has_receipt = rec_epoch is not None
        rec_qty = clean_numeric(row.get("ReceivedQty", 0 if not has_receipt else disp_qty))
        spoiled_qty = clean_numeric(row.get("SpoiledQty", 0))

        # Transit duration calculation
        explicit_transit = clean_numeric(row.get("TransitDurationHrs", -1))
        if explicit_transit > 0:
            transit_hrs = explicit_transit
        elif disp_epoch and rec_epoch and rec_epoch >= disp_epoch:
            transit_hrs = round((rec_epoch - disp_epoch) / 3_600_000, 2)
        elif disp_epoch and not rec_epoch:
            # Transit is pending from dispatch time
            transit_hrs = None
        else:
            transit_hrs = None

        # Cold chain break flag
        cc_val = str(row.get("ColdChainBreak", "")).strip().lower()
        cc_break = cc_val in ("true", "1", "yes", "y", "breach", "fail")
        if transit_hrs and transit_hrs > 48:
            cc_break = True

        # Spoilage & Risk assessment
        risk_flag, risk_reason = assess_egg_risk(
            disp_qty, rec_qty, spoiled_qty, has_receipt, transit_hrs, cc_break
        )

        spoilage_rate = round((spoiled_qty / max(disp_qty, 1.0)) * 100.0, 1)

        cleaned_rows.append({
            "AWCID": awcid,
            "ItemType": item_type,
            "AllocationQty": alloc_qty,
            "SupplierID": supp_id,
            "SupplierName": supp_name,
            "DispatchQty": disp_qty,
            "DispatchDateEpochMs": disp_epoch if disp_epoch else "",
            "dispatch_dt": disp_dt,
            "ReceivedQty": rec_qty if has_receipt else "",
            "ReceiptDateEpochMs": rec_epoch if rec_epoch else "--",
            "receipt_dt": rec_dt,
            "SpoiledQty": spoiled_qty,
            "SpoilageRatePct": spoilage_rate,
            "ColdChainBreak": "True" if cc_break else "False",
            "TransitDurationHrs": transit_hrs if transit_hrs is not None else "",
            "StockoutRiskFlag": risk_flag,
            "RiskReason": risk_reason,
            "transit_delay_flag": risk_flag == "CRITICAL_TRANSIT_DELAY",
            "MonthYear": str(row.get("MonthYear", "82025")).strip() or "82025",
            "data_source": str(row.get("data_source", "synthetic")).strip() or "synthetic"
        })

    return pd.DataFrame(cleaned_rows)
