"""
routers/data_manager.py — Upload, validate and swap in new datasets
====================================================================
Lets the department replace or extend a dataset (for example next month's
delivery records) without touching code:

    1. POST /api/data/validate/{dataset}   upload CSV or Excel -> report
         - column names are matched flexibly (AWC Code / awc_id / AWCID ...)
         - dates may be epoch ms/seconds, ISO or dd-mm-yyyy
         - every row is checked; problems are listed with row numbers
    2. POST /api/data/commit/{upload_id}   replace or append, then rebuild
         - the current file is backed up first
         - the database is rebuilt and every cache is cleared, so all
           screens use the new data immediately
         - if the rebuild fails, the previous file is restored
    3. GET  /api/data/health               what each dataset covers now
    4. POST /api/data/restore              roll back to a backup
    5. GET  /api/data/template/{dataset}   a CSV with the expected columns
"""

import io
import json
import os
from functools import lru_cache
import re
import shutil
import threading
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional

import pandas as pd
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

from db.build import DATA_DIR
from db.egg_parser import parse_egg_records
from db.engine import query, refresh_db

router = APIRouter()

IST = timezone(timedelta(hours=5, minutes=30))
UPLOAD_DIR = os.path.join(DATA_DIR, "uploads")
BACKUP_DIR = os.path.join(DATA_DIR, "backups")


def _split(file: str) -> tuple[str, str]:
    """'x.csv.gz' -> ('x', '.csv.gz'); backups keep the data file's own extension."""
    for ext in (".csv.gz", ".csv"):
        if file.endswith(ext):
            return file[: -len(ext)], ext
    return os.path.splitext(file)
MAX_UPLOAD_MB = 25
MAX_ISSUES_SHOWN = 200
_commit_lock = threading.Lock()


def _norm(name) -> str:
    return re.sub(r"[^a-z0-9]", "", str(name).lower())


DATASETS = {
    "deliveries": {
        "label": "Delivery records (indent, dispatch, receipt)",
        "file": "commodity_inventory_bskit.csv.gz",
        "key": ["AWCID", "ItemType", "MonthYear"],
        "columns": {
            "AWCID": {"required": True, "aliases": ["awc_id", "awc_code", "awccode", "anganwadi_id", "centre_code"]},
            "ItemType": {"required": True, "aliases": ["item", "commodity", "item_type", "itemname"]},
            "IndentQty": {"required": False, "aliases": ["indent", "indent_qty", "indented_qty", "qty_indented"]},
            "SupplierID": {"required": True, "aliases": ["supplier_id", "supplier_code", "vendor_id"]},
            "SupplierName": {"required": True, "aliases": ["supplier", "supplier_name", "vendor", "vendor_name"]},
            "DispatchQty": {"required": True, "aliases": ["dispatch_qty", "qty_dispatched", "dispatched_qty", "quantity_dispatched"]},
            "DispatchDateEpochMs": {"required": True, "aliases": ["dispatch_date", "dispatched_on", "date_of_dispatch", "dispatchdate"]},
            "ReceivedQty": {"required": False, "aliases": ["received_qty", "qty_received", "quantity_received", "receivedqty"]},
            "ReceiptDateEpochMs": {"required": False, "aliases": ["receipt_date", "received_on", "date_of_receipt", "receiptdate"]},
            "MonthYear": {"required": False, "aliases": ["month_year", "month", "batch", "period"]},
            "data_source": {"required": False, "aliases": ["source"]},
        },
        "example": {"AWCID": "101001", "ItemType": "BS KIT", "IndentQty": 6, "SupplierID": "S00056", "SupplierName": "Sree Maruthi Agros",
                    "DispatchQty": 6, "DispatchDateEpochMs": "2025-09-04", "ReceivedQty": 6, "ReceiptDateEpochMs": "2025-09-07",
                    "MonthYear": "92025", "data_source": "department"},
    },
    "awc_sectors": {
        "label": "AWC sector master (AWC → sector, project, district)",
        "file": "awc_master.csv",
        "key": ["AWCID"],
        "columns": {
            "AWCID": {"required": True, "aliases": ["awc_id", "awc_code", "anganwadi_id"]},
            "AWCName": {"required": True, "aliases": ["awc_name", "name", "anganwadi_name"]},
            "Lat": {"required": False, "aliases": ["latitude", "lat"]},
            "Long": {"required": False, "aliases": ["longitude", "lon", "lng"]},
            "ProjectID": {"required": False, "aliases": ["project_id", "project_code"]},
            "ProjectName": {"required": True, "aliases": ["project", "project_name", "icds_project"]},
            "SectorID": {"required": True, "aliases": ["sector_id", "sector_code"]},
            "Sector": {"required": True, "aliases": ["sector", "sector_name"]},
            "DistrictID": {"required": False, "aliases": ["district_id", "district_code"]},
            "District": {"required": True, "aliases": ["district", "district_name"]},
            "Lat_raw": {"required": False, "aliases": []},
            "Long_raw": {"required": False, "aliases": []},
            "CoordSource": {"required": False, "aliases": ["coord_source"]},
            "data_source": {"required": False, "aliases": ["source"]},
        },
        "example": {"AWCID": "101001", "AWCName": "AKKIVALASA", "Lat": 18.4118, "Long": 83.8996, "ProjectID": "51901",
                    "ProjectName": "AMADALAVALASA", "SectorID": "5190102", "Sector": "AMADALAVALASA (M)", "DistrictID": "519",
                    "District": "Srikakulam", "Lat_raw": "", "Long_raw": "", "CoordSource": "department", "data_source": "department"},
    },
    "suppliers": {
        "label": "Supplier, driver and vehicle assignments",
        "file": "supplier_vehicle.csv",
        "key": ["SupplierID", "SectorID", "VehicleNumber"],
        "columns": {
            "SupplierID": {"required": True, "aliases": ["supplier_id", "supplier_code", "vendor_id"]},
            "SupplierName": {"required": True, "aliases": ["supplier", "supplier_name", "vendor_name"]},
            "SupplyItem": {"required": False, "aliases": ["item", "commodity", "supply_item"]},
            "DriverName": {"required": False, "aliases": ["driver", "driver_name"]},
            "VehicleNumber": {"required": False, "aliases": ["vehicle", "vehicle_no", "vehicle_number", "registration"]},
            "SectorID": {"required": True, "aliases": ["sector_id", "sector_code"]},
            "SectorName": {"required": False, "aliases": ["sector", "sector_name"]},
            "data_source": {"required": False, "aliases": ["source"]},
        },
        "example": {"SupplierID": "S00056", "SupplierName": "Sree Maruthi Agros", "SupplyItem": "BS Kit", "DriverName": "murthy",
                    "VehicleNumber": "AP39X1097", "SectorID": "5190102", "SectorName": "AMADALAVALASA (M)", "data_source": "department"},
    },
    "movements": {
        "label": "Supply movements (one row per dispatch to an AWC; eggs and BS kits today)",
        "file": "supply_movements.csv.gz",
        "key": ["MovementID"],
        "columns": {
            "MovementID": {"required": True, "aliases": ["movement_id", "shipment_id", "dispatch_id", "challan_no", "challan_number", "trip_id"]},
            "Commodity": {"required": True, "aliases": ["commodity", "item", "item_type", "itemname", "supply_type"]},
            "SourceType": {"required": False, "aliases": ["source_type", "from_type"]},
            "SourceID": {"required": False, "aliases": ["source_id", "mls_point", "mls_code", "stock_point", "godown", "godown_code"]},
            "SourceName": {"required": False, "aliases": ["source_name", "mls_name", "godown_name"]},
            "FPShopID": {"required": False, "aliases": ["fp_shop", "fp_shop_id", "fps_code", "fps_id", "fair_price_shop"]},
            "AWCID": {"required": True, "aliases": ["awc_id", "awc_code", "awccode", "anganwadi_id", "centre_code"]},
            "Quantity": {"required": True, "aliases": ["qty", "quantity", "dispatch_qty", "dispatched_qty", "quantity_dispatched"]},
            "Unit": {"required": False, "aliases": ["unit", "uom"]},
            "VehicleNumber": {"required": False, "aliases": ["vehicle", "vehicle_no", "vehicle_number", "registration"]},
            "DispatchTime": {"required": True, "aliases": ["dispatch_time", "dispatch_date", "dispatched_on", "date_of_dispatch"]},
            "ExpectedDelivery": {"required": False, "aliases": ["expected_delivery", "expected_date", "due_date", "eta"]},
            "FPReceivedTime": {"required": False, "aliases": ["fp_received_time", "fp_receipt_date", "fps_received_on"]},
            "AWCReceivedTime": {"required": False, "aliases": ["awc_received_time", "receipt_date", "received_on", "date_of_receipt", "delivered_on"]},
            "ReceivedQty": {"required": False, "aliases": ["received_qty", "qty_received", "quantity_received"]},
            "DistributedQty": {"required": False, "aliases": ["distributed_qty", "qty_distributed", "issued_to_beneficiaries"]},
            "Sector": {"required": False, "aliases": ["sector", "sector_name"]},
            "data_source": {"required": False, "aliases": ["source"]},
        },
        "example": {"MovementID": "CS-2026-000123", "Commodity": "Rice", "SourceType": "MLS Point", "SourceID": "MLS-SKL-04",
                    "SourceName": "MLS Point Amadalavalasa", "FPShopID": "FPS-0412", "AWCID": "101001", "Quantity": 120, "Unit": "kg",
                    "VehicleNumber": "AP39X1097", "DispatchTime": "2026-12-02 09:30", "ExpectedDelivery": "2026-12-04 16:00",
                    "FPReceivedTime": "2026-12-03 11:00", "AWCReceivedTime": "2026-12-04 14:20", "ReceivedQty": 120,
                    "DistributedQty": 110, "Sector": "", "data_source": "department"},
    },
    "eggs": {
        "label": "Egg deliveries (perishable)",
        "file": "commodity_inventory_eggs.csv.gz",
        "key": ["AWCID", "MonthYear"],
        "columns": None,  # validated by db.egg_parser, which already accepts many layouts
        "example": {"AWCID": "101001", "ItemType": "Eggs", "AllocationQty": 450, "SupplierID": "S00021", "SupplierName": "AP Egg Federation",
                    "DispatchQty": 450, "DispatchDateEpochMs": "2025-09-04", "ReceivedQty": 448, "ReceiptDateEpochMs": "2025-09-05",
                    "SpoiledQty": 2, "ColdChainBreak": False, "TransitDurationHrs": 20, "MonthYear": "92025", "data_source": "department"},
    },
}


# ---------------------------------------------------------------- parsing helpers

def _read_upload(raw: bytes, filename: str) -> pd.DataFrame:
    name = (filename or "").lower()
    try:
        if name.endswith((".xlsx", ".xls")):
            return pd.read_excel(io.BytesIO(raw), dtype=str).fillna("")
        text = raw.decode("utf-8-sig", errors="replace")
        return pd.read_csv(io.StringIO(text), dtype=str, sep=None, engine="python").fillna("")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not read the file as CSV or Excel: {e}")


def _map_columns(df: pd.DataFrame, spec: dict):
    lookup = {}
    for canon, meta in spec.items():
        for name in [canon] + meta["aliases"]:
            lookup.setdefault(_norm(name), canon)
    mapping, unknown = {}, []
    for col in df.columns:
        canon = lookup.get(_norm(col))
        if canon and canon not in mapping.values():
            mapping[col] = canon
        else:
            unknown.append(col)
    return mapping, unknown


def _to_epoch_ms(value):
    """Return epoch milliseconds as a string, '' for blank, or None if unparseable."""
    s = str(value).strip()
    if s in ("", "--", "nan", "NaN", "None", "null", "NaT"):
        return ""
    try:
        f = float(s)
        if f > 1e11:
            return str(int(f))
        if f > 1e8:
            return str(int(f * 1000))
    except ValueError:
        pass
    for dayfirst in (False, True) if re.match(r"^\d{4}-", s) else (True,):
        ts = pd.to_datetime(s, dayfirst=dayfirst, errors="coerce")
        if pd.notna(ts):
            if ts.tzinfo is None:
                ts = ts.tz_localize("Asia/Kolkata")
            return str(int(ts.timestamp() * 1000))
    return None


def _num(value):
    s = str(value).strip().replace(",", "")
    if s in ("", "nan", "None"):
        return None
    try:
        return float(s)
    except ValueError:
        return "bad"


def _validate_tabular(df: pd.DataFrame, ds: str):
    spec = DATASETS[ds]["columns"]
    mapping, unknown = _map_columns(df, spec)
    df = df.rename(columns=mapping)
    missing = [c for c, m in spec.items() if m["required"] and c not in df.columns]
    errors, warnings = [], []
    if missing:
        return df, mapping, unknown, missing, errors, warnings

    for c in spec:
        if c not in df.columns:
            df[c] = ""
    df = df[list(spec)].copy()
    for c in df.columns:
        df[c] = df[c].astype(str).str.strip()
    if "data_source" in df.columns:
        df["data_source"] = df["data_source"].replace("", "department")

    known_awcs = {r["awc_id"] for r in query("SELECT awc_id FROM awc")}

    def err(i, msg):
        errors.append({"row": int(i) + 2, "message": msg})

    def warn(i, msg):
        warnings.append({"row": int(i) + 2, "message": msg})

    for i, r in df.iterrows():
        if "AWCID" in df.columns:
            if not r["AWCID"]:
                err(i, "AWC ID is empty")
            elif r["AWCID"] not in known_awcs:
                warn(i, f"AWC {r['AWCID']} is not in the statewide AWC master; names and beneficiaries will be missing")

    if ds == "deliveries":
        for i, r in df.iterrows():
            dq, rq, iq = _num(r["DispatchQty"]), _num(r["ReceivedQty"]), _num(r["IndentQty"])
            if dq in (None, "bad") or (isinstance(dq, float) and dq < 0):
                err(i, f"Dispatch quantity '{r['DispatchQty']}' is not a valid number")
            if rq == "bad" or (isinstance(rq, float) and rq < 0):
                err(i, f"Received quantity '{r['ReceivedQty']}' is not a valid number")
            if iq == "bad":
                err(i, f"Indent quantity '{r['IndentQty']}' is not a valid number")
            if isinstance(dq, float) and isinstance(rq, float) and rq > dq:
                warn(i, f"Received ({int(rq)}) is more than dispatched ({int(dq)})")
            d_ms = _to_epoch_ms(r["DispatchDateEpochMs"])
            r_ms = _to_epoch_ms(r["ReceiptDateEpochMs"])
            if not d_ms:
                err(i, f"Dispatch date '{r['DispatchDateEpochMs']}' is missing or not a date")
            if r_ms is None:
                err(i, f"Receipt date '{r['ReceiptDateEpochMs']}' is not a date")
            if d_ms and r_ms and int(r_ms) < int(d_ms):
                warn(i, "Receipt date is before the dispatch date")
            if isinstance(rq, float) and not r_ms:
                warn(i, "Received quantity given without a receipt date; treated as not yet confirmed")
            df.at[i, "DispatchDateEpochMs"] = d_ms or ""
            df.at[i, "ReceiptDateEpochMs"] = r_ms if r_ms else "--"
            if iq is None and isinstance(dq, float):
                df.at[i, "IndentQty"] = str(int(dq))
            for c, v in (("DispatchQty", dq), ("ReceivedQty", rq), ("IndentQty", iq)):
                if isinstance(v, float):
                    df.at[i, c] = str(int(v))
            if not r["MonthYear"] and d_ms:
                dt = pd.Timestamp(int(d_ms), unit="ms", tz="Asia/Kolkata")
                df.at[i, "MonthYear"] = f"{dt.month}{dt.year}"
            elif re.match(r"^\d{4}-\d{1,2}$", r["MonthYear"]):
                y, m = r["MonthYear"].split("-")
                df.at[i, "MonthYear"] = f"{int(m)}{y}"
    if ds == "movements":
        from routers import supply_chain
        for i, r in df.iterrows():
            c = supply_chain.norm_commodity(r["Commodity"])
            if not c:
                err(i, "Commodity is empty")
            elif c not in supply_chain.COMMODITIES:
                warn(i, f"Commodity '{r['Commodity']}' is not one of {', '.join(supply_chain.COMMODITIES)}")
            df.at[i, "Commodity"] = c
            q, rq, dq = _num(r["Quantity"]), _num(r["ReceivedQty"]), _num(r["DistributedQty"])
            if q in (None, "bad") or (isinstance(q, float) and q < 0):
                err(i, f"Quantity '{r['Quantity']}' is not a valid number")
            for name, v in (("Received", rq), ("Distributed", dq)):
                if v == "bad" or (isinstance(v, float) and v < 0):
                    err(i, f"{name} quantity is not a valid number")
            if isinstance(q, float) and isinstance(rq, float) and rq > q:
                warn(i, f"Received ({rq:g}) is more than dispatched ({q:g})")
            if isinstance(rq, float) and isinstance(dq, float) and dq > rq:
                warn(i, f"Distributed ({dq:g}) is more than received ({rq:g})")
            times = {}
            for col in ("DispatchTime", "ExpectedDelivery", "FPReceivedTime", "AWCReceivedTime"):
                ms = _to_epoch_ms(r[col]) if r[col] else None
                if r[col] and not ms:
                    err(i, f"{col} '{r[col]}' is not a date")
                times[col] = pd.Timestamp(int(ms), unit="ms", tz="Asia/Kolkata").tz_localize(None) if ms else None
                df.at[i, col] = times[col].isoformat(timespec="minutes") if times[col] is not None else ""
            if not times["DispatchTime"]:
                err(i, "Dispatch time is missing")
            elif times["ExpectedDelivery"] is not None and times["ExpectedDelivery"] < times["DispatchTime"]:
                err(i, "Expected delivery is before dispatch")
            elif times["AWCReceivedTime"] is not None and times["AWCReceivedTime"] < times["DispatchTime"]:
                warn(i, "AWC receipt is before dispatch")
            if not r["ExpectedDelivery"]:
                warn(i, "No expected delivery time; the usual travel time for this commodity will be used")
            if isinstance(rq, float) and not r["AWCReceivedTime"]:
                warn(i, "Received quantity given without a receipt time; treated as still in transit")
            for col, v in (("Quantity", q), ("ReceivedQty", rq), ("DistributedQty", dq)):
                if isinstance(v, float):
                    df.at[i, col] = f"{v:g}"
    if ds == "awc_sectors":
        for c in ("Lat", "Long"):
            bad = df[c].apply(lambda v: _num(v) == "bad")
            for i in df.index[bad]:
                err(i, f"{c} '{df.at[i, c]}' is not a number")
        df["Lat_raw"] = df["Lat_raw"].where(df["Lat_raw"] != "", df["Lat"])
        df["Long_raw"] = df["Long_raw"].where(df["Long_raw"] != "", df["Long"])
        df["CoordSource"] = df["CoordSource"].replace("", "department")

    key = [k for k in DATASETS[ds]["key"] if k in df.columns]
    dup = df.duplicated(subset=key, keep=False) & (df[key] != "").all(axis=1)
    for i in df.index[dup]:
        err(i, "Duplicate row for " + ", ".join(f"{k}={df.at[i, k]}" for k in key))
    return df, mapping, unknown, missing, errors, warnings


def _validate_eggs(df: pd.DataFrame):
    errors, warnings = [], []
    try:
        parsed = parse_egg_records(df.copy())
    except Exception as e:
        return df, {}, [], ["(egg layout)"], [{"row": 0, "message": f"Egg records could not be parsed: {e}"}], warnings
    if "AWCID" not in parsed.columns:
        return df, {}, [], ["AWCID"], errors, warnings
    known = {r["awc_id"] for r in query("SELECT awc_id FROM awc")}
    for i, a in enumerate(parsed["AWCID"].astype(str).str.strip()):
        if not a:
            errors.append({"row": i + 2, "message": "AWC ID is empty"})
        elif a not in known:
            warnings.append({"row": i + 2, "message": f"AWC {a} is not in the statewide AWC master"})
    if "data_source" not in df.columns:
        df["data_source"] = "department"
    return df, {}, [], [], errors, warnings


def _meta_path(upload_id):
    return os.path.join(UPLOAD_DIR, f"{upload_id}.json")


def _check_id(upload_id: str):
    if not re.fullmatch(r"[0-9a-f]{32}", upload_id or ""):
        raise HTTPException(status_code=400, detail="Invalid upload id")


def invalidate_all_caches():
    """Clear every in-memory cache built from the data files."""
    from routers import public_data, reachability, storage_fit, supply_chain
    reachability.invalidate_cache()
    supply_chain.invalidate()
    storage_fit._df_cached.cache_clear()
    public_data._project_districts.cache_clear()


# ---------------------------------------------------------------- endpoints

@router.get("/datasets")
def datasets():
    return {"datasets": [
        {"id": k, "label": v["label"], "file": v["file"],
         "required_columns": [c for c, m in (v["columns"] or {}).items() if m["required"]] or ["AWCID", "DispatchQty", "dates (flexible)"],
         "optional_columns": [c for c, m in (v["columns"] or {}).items() if not m["required"]]}
        for k, v in DATASETS.items()
    ]}


@router.get("/template/{dataset}")
def template(dataset: str):
    if dataset not in DATASETS:
        raise HTTPException(status_code=404, detail=f"Unknown dataset {dataset}")
    df = pd.DataFrame([DATASETS[dataset]["example"]])
    return Response(df.to_csv(index=False), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="template-{dataset}.csv"'})


@router.post("/validate/{dataset}")
async def validate(dataset: str, file: UploadFile = File(...)):
    if dataset not in DATASETS:
        raise HTTPException(status_code=404, detail=f"Unknown dataset {dataset}")
    raw = await file.read()
    if len(raw) > MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File is larger than {MAX_UPLOAD_MB} MB")
    df = _read_upload(raw, file.filename)
    if df.empty:
        raise HTTPException(status_code=400, detail="The file has no data rows")

    if dataset == "eggs":
        clean, mapping, unknown, missing, errors, warnings = _validate_eggs(df)
    else:
        clean, mapping, unknown, missing, errors, warnings = _validate_tabular(df, dataset)

    bad_rows = sorted({e["row"] for e in errors if e["row"] > 0})
    upload_id = uuid.uuid4().hex
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    can_commit = not missing and len(bad_rows) < len(clean)
    if not missing:
        clean.to_csv(os.path.join(UPLOAD_DIR, f"{upload_id}.csv"), index=False)
    meta = {"upload_id": upload_id, "dataset": dataset, "filename": file.filename, "rows": int(len(clean)),
            "bad_rows": bad_rows, "uploaded_at": datetime.now(IST).isoformat(timespec="seconds")}
    with open(_meta_path(upload_id), "w") as f:
        json.dump(meta, f)

    return {
        **meta,
        "column_mapping": {k: v for k, v in mapping.items() if k != v},
        "missing_required_columns": missing,
        "ignored_columns": unknown,
        "errors": errors[:MAX_ISSUES_SHOWN],
        "warnings": warnings[:MAX_ISSUES_SHOWN],
        "error_count": len(errors),
        "warning_count": len(warnings),
        "valid_rows": int(len(clean) - len(bad_rows)) if not missing else 0,
        "can_commit": can_commit,
        "can_commit_all": can_commit and not errors,
        "preview": clean.head(8).to_dict(orient="records") if not missing else [],
    }


class CommitRequest(BaseModel):
    mode: str = "replace"          # replace | append
    skip_invalid_rows: bool = False


@router.post("/commit/{upload_id}")
def commit(upload_id: str, body: CommitRequest):
    _check_id(upload_id)
    if body.mode not in ("replace", "append"):
        raise HTTPException(status_code=400, detail="mode must be replace or append")
    meta_file, data_file = _meta_path(upload_id), os.path.join(UPLOAD_DIR, f"{upload_id}.csv")
    if not (os.path.exists(meta_file) and os.path.exists(data_file)):
        raise HTTPException(status_code=404, detail="Upload not found or not valid. Validate the file again.")
    meta = json.load(open(meta_file))
    ds = meta["dataset"]
    if meta["bad_rows"] and not body.skip_invalid_rows:
        raise HTTPException(status_code=400, detail=f"{len(meta['bad_rows'])} rows have errors. Fix them, or choose to skip invalid rows.")

    new = pd.read_csv(data_file, dtype=str).fillna("")
    if meta["bad_rows"]:
        new = new.drop(index=[r - 2 for r in meta["bad_rows"] if 0 <= r - 2 < len(new)])
    if new.empty:
        raise HTTPException(status_code=400, detail="No valid rows to load")

    target = os.path.join(DATA_DIR, DATASETS[ds]["file"])
    with _commit_lock:
        if body.mode == "append" and os.path.exists(target):
            old = pd.read_csv(target, dtype=str).fillna("")
            key = [k for k in DATASETS[ds]["key"] if k in old.columns and k in new.columns]
            merged = pd.concat([old, new], ignore_index=True)
            new = merged.drop_duplicates(subset=key, keep="last") if key else merged

        os.makedirs(BACKUP_DIR, exist_ok=True)
        backup = None
        if os.path.exists(target):
            stamp = datetime.now(IST).strftime("%Y%m%d-%H%M%S")
            stem, ext = _split(DATASETS[ds]["file"])
            backup = os.path.join(BACKUP_DIR, f"{stem}.{stamp}{ext}")
            shutil.copy2(target, backup)
        new.to_csv(target, index=False)
        try:
            refresh_db()
        except Exception as e:
            if backup:
                shutil.copy2(backup, target)
                refresh_db()
            raise HTTPException(status_code=500, detail=f"Rebuild failed, previous data restored: {e}")
        invalidate_all_caches()

    for f in (meta_file, data_file):
        os.remove(f)
    return {"status": "loaded", "dataset": ds, "mode": body.mode, "rows_now": int(len(new)),
            "backup": os.path.basename(backup) if backup else None, "health": health()["datasets"][ds]}


@lru_cache(maxsize=32)
def _file_stats(path: str, _n_awcs: int, _mtime: float, _size: int) -> dict:
    """Row and AWC counts for one data file, read again only when the file changes."""
    awc_ids = {r["awc_id"] for r in query("SELECT awc_id FROM awc")}
    cols = pd.read_csv(path, dtype=str, nrows=0).columns
    use = [c for c in ("AWCID", "data_source") if c in cols] or [cols[0]]
    df = pd.read_csv(path, dtype=str, usecols=use).fillna("")
    info = {"rows": int(len(df)), "updated_at": datetime.fromtimestamp(_mtime, IST).isoformat(timespec="seconds")}
    if "AWCID" in df.columns:
        ids = set(df["AWCID"].str.strip())
        info["awcs"] = len(ids)
        info["awcs_not_in_master"] = len(ids - awc_ids)
    if "data_source" in df.columns:
        info["data_source"] = df["data_source"].value_counts().to_dict()
    return info


@router.get("/health")
def health():
    from routers import receipts
    out = {}
    awc_ids = {r["awc_id"] for r in query("SELECT awc_id FROM awc")}
    for ds, spec in DATASETS.items():
        path = os.path.join(DATA_DIR, spec["file"])
        info = {"label": spec["label"], "file": spec["file"], "exists": os.path.exists(path)}
        if info["exists"]:
            info.update(_file_stats(path, len(awc_ids), os.path.getmtime(path), os.path.getsize(path)))
        info["backups"] = sorted(
            (f for f in os.listdir(BACKUP_DIR) if f.startswith(_split(spec["file"])[0] + ".")), reverse=True
        )[:10] if os.path.isdir(BACKUP_DIR) else []
        out[ds] = info
    out["deliveries"]["coverage"] = receipts.delivery_scope()
    from routers import supply_chain
    out["movements"]["coverage"] = supply_chain.status()
    return {"datasets": out, "statewide_awcs": len(awc_ids)}


class RestoreRequest(BaseModel):
    dataset: str
    backup: str


@router.post("/restore")
def restore(body: RestoreRequest):
    if body.dataset not in DATASETS:
        raise HTTPException(status_code=404, detail=f"Unknown dataset {body.dataset}")
    stem, ext = _split(DATASETS[body.dataset]["file"])
    prefix = stem + "."
    if not re.fullmatch(re.escape(prefix) + r"\d{8}-\d{6}" + re.escape(ext), body.backup):
        raise HTTPException(status_code=400, detail="Not a backup of this dataset")
    src = os.path.join(BACKUP_DIR, body.backup)
    if not os.path.exists(src):
        raise HTTPException(status_code=404, detail="Backup not found")
    target = os.path.join(DATA_DIR, DATASETS[body.dataset]["file"])
    with _commit_lock:
        stamp = datetime.now(IST).strftime("%Y%m%d-%H%M%S")
        shutil.copy2(target, os.path.join(BACKUP_DIR, f"{prefix}{stamp}{ext}"))
        shutil.copy2(src, target)
        refresh_db()
        invalidate_all_caches()
    return {"status": "restored", "dataset": body.dataset, "from": body.backup, "health": health()["datasets"][body.dataset]}
