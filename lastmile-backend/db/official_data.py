"""
db/official_data.py — Load the WD&CW department's datasets into the app
========================================================================
Converts the four files shared by the department into the files every screen
reads, replacing whatever was there before:

    dataset_wdcwmaster.xlsx          -> data/awc_master.csv
    dataset_supplier_vehicle.xlsx    -> data/supplier_vehicle.csv
    dataset_kit_inventory_log.xlsx   -> data/commodity_inventory_bskit.csv.gz
    dataset_egg_inventory_log.xlsx   -> data/commodity_inventory_eggs.csv.gz
    (kits + eggs)                    -> data/supply_movements.csv.gz

The movement file is the one the supply engine (routers/supply_chain.py) reads:
one row per dispatch to an AWC, with its dispatch and receipt dates. The
department's records have no expected delivery time, so each dispatch is given
DELIVERY_WINDOW_HOURS (the same 72 hours after which an unconfirmed delivery is
escalated to the supervisor). Change it once the department confirms its norm.

Rows that repeat another row exactly (same AWC, month, item and every value)
are dropped; the department's logs contain a few such copies.

Usage:
    python -m db.official_data <folder with the four .xlsx or .csv files>

Files may be .xlsx or .csv, matched by name (wdcwmaster, supplier_vehicle,
kit_inventory, egg_inventory). The database is rebuilt on the next start.
"""

import glob
import os
import sys

import numpy as np
import pandas as pd

from db.build import DATA_DIR

DELIVERY_WINDOW_HOURS = 72

FILES = {
    "master": "wdcwmaster",
    "suppliers": "supplier_vehicle",
    "kits": "kit_inventory",
    "eggs": "egg_inventory",
}
OUT = {
    "master": "awc_master.csv",
    "suppliers": "supplier_vehicle.csv",
    "kits": "commodity_inventory_bskit.csv.gz",
    "eggs": "commodity_inventory_eggs.csv.gz",
    "movements": "supply_movements.csv.gz",
}


def _find(folder: str, key: str) -> str:
    hits = [p for p in glob.glob(os.path.join(folder, "**", "*"), recursive=True)
            if key in os.path.basename(p).lower() and p.lower().endswith((".xlsx", ".xls", ".csv"))]
    if not hits:
        raise SystemExit(f"No file with '{key}' in its name found in {folder}")
    return sorted(hits)[0]


def _read(path: str) -> pd.DataFrame:
    df = pd.read_excel(path, dtype=str) if path.lower().endswith((".xlsx", ".xls")) else pd.read_csv(path, dtype=str)
    df.columns = [str(c).strip() for c in df.columns]
    return df.fillna("").apply(lambda s: s.str.strip())


def _blank_null(s: pd.Series) -> pd.Series:
    return s.where(~s.str.upper().isin(["NULL", "NAN", "NONE", "--"]), "")


def _num(s: pd.Series) -> pd.Series:
    """Quantities as plain numbers ('6.0' -> '6'), '' when missing."""
    n = pd.to_numeric(_blank_null(s), errors="coerce")
    return n.map(lambda v: "" if pd.isna(v) else (str(int(v)) if float(v).is_integer() else str(v)))


def _epoch_ms(s: pd.Series) -> pd.Series:
    """Dates as epoch milliseconds (midnight IST), '' when missing."""
    ts = pd.to_datetime(_blank_null(s), errors="coerce").dt.tz_localize("Asia/Kolkata")
    ms = ((ts - pd.Timestamp(0, tz="UTC")) // pd.Timedelta(milliseconds=1)).astype("Int64")
    return ms.astype(str).where(ts.notna(), "")


def master(df: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame({
        "AWCID": df["AWCID"], "AWCName": df["AWC Name"],
        "Lat": pd.to_numeric(df["Lat"], errors="coerce"), "Long": pd.to_numeric(df["Long"], errors="coerce"),
        "ProjectID": df["ProjectID"], "ProjectName": df["Project Name"],
        "SectorID": df["SectorID"], "Sector": df["Sector"],
        "DistrictID": df["DistrictID"], "District": df["District"],
    })
    out["Lat_raw"], out["Long_raw"] = out["Lat"], out["Long"]
    # A location outside Andhra Pradesh is a data-entry error: keep it as raw, not as the location.
    bad = ~(out["Lat"].between(12.5, 19.5) & out["Long"].between(76.5, 85.0))
    out.loc[bad, ["Lat", "Long"]] = np.nan
    out["CoordSource"] = np.where(bad, "missing", "department")
    out["data_source"] = "department"
    return out.drop_duplicates("AWCID", keep="last")


def suppliers(df: pd.DataFrame) -> pd.DataFrame:
    return pd.DataFrame({
        "SupplierID": df["SupplierID"], "SupplierName": df["SupplierName"],
        "SupplyItem": df["Suppliy Item"] if "Suppliy Item" in df else df.get("Supply Item", ""),
        "DriverName": df["DriverName"].str.title(),
        "VehicleNumber": (df["Vechicle Number"] if "Vechicle Number" in df else df.get("Vehicle Number", "")).str.upper().str.replace(" ", ""),
        "SectorID": df["SectorID"], "SectorName": df["SectorName"], "data_source": "department",
    })


def _log(df: pd.DataFrame, item: str) -> pd.DataFrame:
    """The kit and egg logs share one layout."""
    df = df.drop_duplicates()
    month = pd.to_numeric(df["Month"], errors="coerce").astype("Int64").astype(str)
    out = pd.DataFrame({
        "AWCID": df["AWCID"], "ItemType": item, "IndentQty": _num(df["Indent Qty"]),
        "SupplierID": df["SupplierID"], "SupplierName": df["SupplierName"],
        "DispatchQty": _num(df["Dispatch Qty"]), "DispatchDateEpochMs": _epoch_ms(df["Dispatch Date"]),
        "ReceivedQty": _num(df["Received Qty"]), "ReceiptDateEpochMs": _epoch_ms(df["Receipt Date"]),
        "MonthYear": month + df["Year"].str[:4], "data_source": "department",
    })
    out.loc[out["ReceiptDateEpochMs"] == "", "ReceiptDateEpochMs"] = "--"
    return out


def kits(df: pd.DataFrame) -> pd.DataFrame:
    return _log(df, "BS KIT").drop_duplicates(["AWCID", "MonthYear"], keep="last")


def eggs(df: pd.DataFrame) -> pd.DataFrame:
    df = df.drop_duplicates()
    out = _log(df, "Eggs").rename(columns={"IndentQty": "AllocationQty"})
    out.insert(2, "Phase", df["ItemType"].str.extract(r"(\d+)", expand=False).fillna("1"))
    return out.drop_duplicates(["AWCID", "MonthYear", "Phase"], keep="last")


def movements(kit: pd.DataFrame, egg: pd.DataFrame, awc: pd.DataFrame, sv: pd.DataFrame) -> pd.DataFrame:
    """One row per dispatch, in the columns of the supply movement file."""
    sector = awc.set_index("AWCID")["SectorID"]
    sector_name = awc.set_index("AWCID")["Sector"]
    vehicle = sv.drop_duplicates(["SupplierID", "SectorID"]).set_index(["SupplierID", "SectorID"])["VehicleNumber"]
    frames = []
    for df, commodity, unit, qty_col in [(kit, "BS Kit", "kits", "IndentQty"), (egg, "Eggs", "eggs", "AllocationQty")]:
        d = df[(df["DispatchDateEpochMs"] != "") & (pd.to_numeric(df["DispatchQty"], errors="coerce") > 0)].copy()
        dispatch = pd.to_datetime(pd.to_numeric(d["DispatchDateEpochMs"]), unit="ms", utc=True).dt.tz_convert("Asia/Kolkata").dt.tz_localize(None)
        got = pd.to_numeric(d["ReceiptDateEpochMs"].replace("--", ""), errors="coerce")
        received = pd.to_datetime(got, unit="ms", utc=True).dt.tz_convert("Asia/Kolkata").dt.tz_localize(None)
        phase = ("-P" + d["Phase"]) if "Phase" in d else ""
        sec = d["AWCID"].map(sector)
        keys = pd.MultiIndex.from_arrays([d["SupplierID"], sec.fillna("")])
        fmt = lambda t: t.dt.strftime("%Y-%m-%dT%H:%M").where(t.notna(), "")  # noqa: E731
        frames.append(pd.DataFrame({
            "MovementID": commodity.replace(" ", "").upper() + "-" + d["AWCID"] + "-" + d["MonthYear"] + phase,
            "Commodity": commodity, "SourceType": "Stock Point", "SourceID": d["SupplierID"], "SourceName": d["SupplierName"],
            "FPShopID": "", "AWCID": d["AWCID"], "Quantity": d["DispatchQty"], "Unit": unit,
            "VehicleNumber": pd.Series(vehicle.reindex(keys).values, index=d.index).fillna(""),
            "DispatchTime": fmt(dispatch), "ExpectedDelivery": fmt(dispatch + pd.Timedelta(hours=DELIVERY_WINDOW_HOURS)),
            "FPReceivedTime": "", "AWCReceivedTime": fmt(received),
            "ReceivedQty": d["ReceivedQty"].where(received.notna(), ""), "DistributedQty": "",
            "Sector": d["AWCID"].map(sector_name).fillna(""), "IndentQty": d[qty_col], "data_source": "department",
        }))
    return pd.concat(frames, ignore_index=True)


def load(folder: str, out_dir: str = DATA_DIR, verbose: bool = True) -> dict:
    raw = {k: _read(_find(folder, v)) for k, v in FILES.items()}
    awc, sv = master(raw["master"]), suppliers(raw["suppliers"])
    kit, egg = kits(raw["kits"]), eggs(raw["eggs"])
    mv = movements(kit, egg, awc, sv)
    counts = {}
    for key, df in [("master", awc), ("suppliers", sv), ("kits", kit), ("eggs", egg), ("movements", mv)]:
        df.to_csv(os.path.join(out_dir, OUT[key]), index=False)
        counts[OUT[key]] = len(df)
        if verbose:
            print(f"  {OUT[key]}: {len(df):,} rows")
    return counts


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    load(sys.argv[1])
