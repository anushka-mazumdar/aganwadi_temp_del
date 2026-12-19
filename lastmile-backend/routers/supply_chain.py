"""
routers/supply_chain.py — Supply movement tracking, delay prediction, stock and alerts
=====================================================================================
One engine behind every supply screen. It reads the movement file
(data/supply_movements.csv.gz, one row per dispatch to an AWC, written from the
department's egg and BS-kit logs by db/official_data.py) and calculates
everything else from it, so a new file from the department changes every
screen without code changes:

  status       Delivered / Delayed / On Time, worked out from the dispatch,
               expected and received times (nothing is stored as a label)
  stage        MLS Point -> FP Shop -> AWC (Rice, Dal, P. Oil)
               Stock Point -> AWC -> beneficiaries (Milk, Eggs, Kits, Balamrutham)
  prediction   a model trained on the file's own delivery history predicts
               which open shipments will be late, with reasons; accuracy is
               measured on the latest 20% of history it has not seen
  stock        days of stock left at each AWC from its last receipt and the
               usual gap between deliveries
  alerts       delayed and at-risk shipments, stock-outs, short deliveries and
               stalled distribution, each sent to the right level
               (Supervisor, CDPO/BCA, DCDA, State)
  levels       State -> District -> ICDS Project -> Sector -> AWC

The AWC hierarchy (names, project, sector, beneficiaries, location) comes
from the statewide AWC master, so the movement file only needs the AWC code.
"""

import os
import threading
from datetime import datetime, timedelta, timezone
from typing import Optional

import numpy as np
import pandas as pd
from fastapi import APIRouter, Header, HTTPException, Query
from pydantic import BaseModel

from db.build import DATA_DIR
from db import engine as db_engine

router = APIRouter()

IST = timezone(timedelta(hours=5, minutes=30))
MOVEMENTS_FILE = "supply_movements.csv.gz"
COMMODITIES = ["Rice", "Dal", "P. Oil", "Milk", "Eggs", "Nutrition Kits", "Balamrutham"]
MLS_ITEMS = {"Rice", "Dal", "P. Oil"}
GRACE_HOURS = 2          # arriving up to 2 hours after the expected time still counts as on time
HIGH_RISK, MEDIUM_RISK = 0.6, 0.35
LOW_STOCK_DAYS = 5
# Centres carry some stock over from the last delivery. Assumed buffer = a quarter of the
# usual delivery gap (about a week for monthly items); set it from the GO once confirmed.
BUFFER_SHARE = 0.25
TARGETS = {"on_time_delivery_pct": 95, "prediction_accuracy_pct": 90}

# Who acts on an alert, by how long the problem has gone on.
ROLES = {"SUPERVISOR": "Sector Supervisor", "BCA": "CDPO / BCA (ICDS Project)",
         "DCDA": "DCDA / DPA (District)", "STATE": "State IT Team / Department"}

COMMODITY_ALIASES = {
    "rice": "Rice", "dal": "Dal", "redgram": "Dal", "toordal": "Dal", "poil": "P. Oil", "oil": "P. Oil",
    "palmoil": "P. Oil", "palmolein": "P. Oil", "milk": "Milk", "eggs": "Eggs", "egg": "Eggs",
    "nutritionkits": "Nutrition Kits", "nutritionkit": "Nutrition Kits", "nkits": "Nutrition Kits",
    "balamrutham": "Balamrutham", "balamrutham kg": "Balamrutham", "bskit": "BS Kit",
}
# Who each commodity feeds, to count the people an alert affects.
COMMODITY_PEOPLE = {"BS Kit": "total", "Rice": "total", "Dal": "total", "P. Oil": "total", "Eggs": "total",
                    "Milk": "women", "Nutrition Kits": "women", "Balamrutham": "child_6m_3"}

# Two sources run through the same engine:
#   movements   every egg and BS-kit dispatch in the department's logs (the movement file)
#   department  the BS-kit delivery records only
# Both have Anganwadi worker confirmations (app, IVR, handshake) applied.
SOURCES = {
    "movements": "Department dispatch records (eggs and BS kits)",
    "department": "Department BS-kit delivery records",
}
# Department records carry no expected delivery time. Assumed window: the same 72 hours after
# which an unconfirmed delivery is escalated to the supervisor (routers/receipts.py).
DEPARTMENT_DELIVERY_HOURS = 72

_lock = threading.RLock()
_cache: dict = {}


def movements_path() -> str:
    return os.path.join(DATA_DIR, MOVEMENTS_FILE)


def norm_commodity(v) -> str:
    s = str(v or "").strip()
    key = "".join(ch for ch in s.lower() if ch.isalnum())
    return COMMODITY_ALIASES.get(key, s.title() if s else s)


def invalidate():
    with _lock:
        _cache.clear()


def _source(source) -> str:
    # Direct calls from other routers may pass FastAPI's Query default object.
    source = (source if isinstance(source, str) and source else "movements").strip().lower()
    if source not in SOURCES:
        raise HTTPException(status_code=400, detail=f"source must be one of {list(SOURCES)}")
    return source


# ---------------------------------------------------------------- loading

def _by_value(s: pd.Series, fn) -> pd.Series:
    """Apply fn once per distinct value (the movement file has 800k rows but few distinct values per column)."""
    u = s.unique()
    return s.map(dict(zip(u, map(fn, u)))) if len(u) < len(s) // 4 else s.map(fn)


def _strip(s: pd.Series) -> pd.Series:
    return _by_value(s, lambda v: str(v).strip())


def _read(source: str = "movements") -> pd.DataFrame:
    raw = _read_department() if source == "department" else _read_movement_file()
    if raw is None or raw.empty:
        return pd.DataFrame()
    col = lambda c: raw[c] if c in raw.columns else pd.Series([""] * len(raw), index=raw.index)
    df = pd.DataFrame({
        "movement_id": col("MovementID").str.strip(),
        "commodity": _by_value(col("Commodity"), norm_commodity),
        "source_type": _strip(col("SourceType")),
        "source_id": _strip(col("SourceID")),
        "source_name": _strip(col("SourceName")),
        "fp_shop_id": _strip(col("FPShopID")),
        "awc_id": _strip(col("AWCID")),
        "quantity": pd.to_numeric(col("Quantity"), errors="coerce"),
        "unit": _strip(col("Unit")),
        "vehicle": _by_value(col("VehicleNumber"), lambda v: str(v).strip().upper()),
        "dispatch_time": pd.to_datetime(col("DispatchTime"), errors="coerce"),
        "expected_delivery": pd.to_datetime(col("ExpectedDelivery"), errors="coerce"),
        "fp_received_time": pd.to_datetime(col("FPReceivedTime"), errors="coerce"),
        "awc_received_time": pd.to_datetime(col("AWCReceivedTime"), errors="coerce"),
        "received_qty": pd.to_numeric(col("ReceivedQty"), errors="coerce"),
        "distributed_qty": pd.to_numeric(col("DistributedQty"), errors="coerce"),
        "row_sector": _strip(col("Sector")),
        "data_source": _strip(col("data_source")).replace("", "department"),
    })
    df = df[(df["movement_id"] != "") & (df["awc_id"] != "") & df["dispatch_time"].notna()].copy()
    df["source_type"] = np.where(df["source_type"].str.lower().str.contains("mls")
                                 | ((df["source_type"] == "") & df["commodity"].isin(MLS_ITEMS)), "MLS Point", "Stock Point")
    df.loc[df["source_id"] == "", "source_id"] = df["source_type"]
    df.loc[df["source_name"] == "", "source_name"] = df["source_id"]
    df.loc[df["vehicle"] == "", "vehicle"] = "NOT RECORDED"
    # A missing expected time gets the median planned time for that commodity.
    planned = (df["expected_delivery"] - df["dispatch_time"]).dt.total_seconds() / 3600
    fill = planned.groupby(df["commodity"]).transform("median").fillna(48)
    df["expected_delivery"] = df["expected_delivery"].fillna(df["dispatch_time"] + pd.to_timedelta(fill, unit="h"))
    df["planned_hours"] = ((df["expected_delivery"] - df["dispatch_time"]).dt.total_seconds() / 3600).clip(lower=1)
    return df.drop_duplicates("movement_id", keep="last").reset_index(drop=True)


def _read_movement_file():
    path = movements_path()
    if not os.path.exists(path):
        return None
    return _apply_worker_confirmations(pd.read_csv(path, dtype=str).fillna(""))


def _ist_minutes(iso: str) -> str:
    """'2026-12-06T10:15:00+05:30' -> '2026-12-06T10:15' (India time, as in the movement file)."""
    t = pd.Timestamp(iso)
    if t.tzinfo is not None:
        t = t.tz_convert("Asia/Kolkata").tz_localize(None)
    return t.strftime("%Y-%m-%dT%H:%M")


def _apply_worker_confirmations(df: pd.DataFrame) -> pd.DataFrame:
    """A BS-kit dispatch with no receipt in the department's file takes the worker's confirmation
    (app, IVR or handshake, routers/receipts.py), so it shows as received on every screen."""
    from routers import receipts
    conf = receipts._confirmations()
    if not conf or "MovementID" not in df.columns:
        return df
    by_id = {f"{item.replace(' ', '')}-{awc}-{batch}": c for (awc, item, batch), c in conf.items()}
    hit = df["MovementID"].isin(by_id) & (df["AWCReceivedTime"] == "")
    if hit.any():
        c = df.loc[hit, "MovementID"].map(by_id)
        df.loc[hit, "AWCReceivedTime"] = c.map(lambda x: _ist_minutes(x["confirmed_at"]))
        df.loc[hit, "ReceivedQty"] = c.map(lambda x: str(x["received_qty"]))
        df.loc[hit, "data_source"] = "department + worker confirmation"
    return df


def _read_department():
    """Department delivery records in the movement file's columns. Worker confirmations replace
    'unconfirmed' rows (routers/receipts.py), so a receipt confirmed on the app shows as delivered here."""
    from routers import receipts
    rows = receipts.bskit_rows_with_aww()
    vehicles = {}
    for v in db_engine.query("SELECT SupplierID, SectorID, VehicleNumber FROM supplier_vehicle"):
        vehicles.setdefault((str(v["SupplierID"]), str(v["SectorID"])), v["VehicleNumber"])
    out = []
    for r in rows:
        qty = float(r.get("DispatchQty") or 0)
        if qty <= 0 or not r.get("dispatch_dt"):
            continue  # nothing was indented or dispatched
        dispatch = pd.Timestamp(r["dispatch_dt"])
        dispatch = dispatch.tz_convert("Asia/Kolkata").tz_localize(None) if dispatch.tzinfo else dispatch
        got = r.get("receipt_dt")
        got = pd.Timestamp(got) if got else None
        if got is not None and got.tzinfo:
            got = got.tz_convert("Asia/Kolkata").tz_localize(None)
        out.append({
            "MovementID": f"DEPT-{r['AWCID']}-{str(r['ItemType']).replace(' ', '')}-{r['MonthYear']}",
            "Commodity": r["ItemType"], "SourceType": "Stock Point", "SourceID": r.get("SupplierID") or "",
            "SourceName": r.get("SupplierName") or "", "FPShopID": "", "AWCID": r["AWCID"], "Quantity": qty,
            "Unit": "kits" if "KIT" in str(r["ItemType"]).upper() else "units",
            "VehicleNumber": vehicles.get((str(r.get("SupplierID")), str(r.get("sector_id") or r.get("SectorID"))), ""),
            "DispatchTime": dispatch.isoformat(), "ExpectedDelivery": (dispatch + timedelta(hours=DEPARTMENT_DELIVERY_HOURS)).isoformat(),
            "FPReceivedTime": "", "AWCReceivedTime": got.isoformat() if got is not None else "",
            "ReceivedQty": r.get("ReceivedQty") if got is not None else "", "DistributedQty": "", "Sector": "",
            "data_source": r.get("confirmed_by") and "department + worker confirmation" or (r.get("data_source") or "department"),
        })
    return pd.DataFrame(out).astype(str).replace({"None": "", "nan": ""}) if out else None


def _awc_info(ids) -> pd.DataFrame:
    ids = sorted(set(ids))
    if not ids:
        return pd.DataFrame(columns=["awc_id"])
    out = []
    for i in range(0, len(ids), 900):
        chunk = ids[i:i + 900]
        out.append(pd.read_sql(f"""
            SELECT awc_id, awc_name, district, project, sector_name, block, lat, lon, geo_confidence, mandal_distance_km,
                   COALESCE(pw_count,0)+COALESCE(lm_count,0) AS women, COALESCE(child_6m_3_count,0) AS child_6m_3,
                   COALESCE(child_6m_3_count,0)+COALESCE(child_3y_6_count,0) AS children,
                   COALESCE(total_beneficiaries,0) AS total
            FROM awc WHERE awc_id IN ({",".join("?" * len(chunk))})
        """, db_engine.get_db(), params=chunk))
    return pd.concat(out, ignore_index=True)


def _as_of(df: pd.DataFrame) -> tuple[datetime, bool]:
    """Status is worked out 'as of' now, or as of the last record when the file has not been updated recently."""
    override = os.environ.get("LASTMILE_AS_OF")
    if override:
        return pd.Timestamp(override).to_pydatetime(), True
    now = datetime.now(IST).replace(tzinfo=None)
    # Worker confirmations carry today's date; counting them would make an old department file look
    # current and turn every unconfirmed dispatch into one that is months late.
    src = df["data_source"].astype(str) if "data_source" in df else pd.Series("", index=df.index)
    dept = ~src.str.contains("worker", case=False)
    latest = pd.concat([df["dispatch_time"], df["fp_received_time"], df.loc[dept, "awc_received_time"]]).max()
    if pd.isna(latest):
        return now, False
    latest = latest.to_pydatetime()
    if now - latest > timedelta(days=2):
        return latest + timedelta(hours=1), True
    return now, False


# ---------------------------------------------------------------- status and stage

def _status(df: pd.DataFrame, as_of: datetime) -> pd.DataFrame:
    delivered = df["awc_received_time"].notna()
    df = df[df["dispatch_time"] <= as_of].copy()
    delivered = delivered.loc[df.index]
    overdue = ~delivered & (df["expected_delivery"] < as_of)
    df["delivered"] = delivered
    df["status"] = np.where(delivered, "Delivered", np.where(overdue, "Delayed", "On Time"))
    late_h = np.where(delivered, (df["awc_received_time"] - df["expected_delivery"]).dt.total_seconds() / 3600,
                      np.where(overdue, (as_of - df["expected_delivery"]).dt.total_seconds() / 3600, np.nan))
    df["hours_late"] = np.round(np.clip(late_h, 0, None), 1)
    df["arrived_late"] = delivered & (df["hours_late"] > GRACE_HOURS)
    df["late"] = df["arrived_late"] | overdue
    mls = df["source_type"] == "MLS Point"
    fp_done = df["fp_received_time"].notna()
    distributed = df["distributed_qty"].notna()
    df["current_stage"] = np.select(
        [delivered & distributed, delivered, mls & fp_done, mls],
        ["Distributed to beneficiaries", "At AWC", "FP Shop → AWC", "MLS Point → FP Shop"],
        default="Stock Point → AWC")
    df["internal_status"] = np.where(delivered, "Delivered", np.where(overdue, "Delayed", "In_Transit"))
    return df


# ---------------------------------------------------------------- delay prediction

CAT_FEATURES = ["commodity", "source_id", "vehicle", "project", "weekday"]
NUM_FEATURES = ["planned_hours", "distance_km", "log_qty", "month"]
FEATURE_LABEL = {"commodity": "Commodity", "source_id": "Source", "vehicle": "Vehicle", "project": "ICDS Project",
                 "weekday": "Dispatch day", "planned_hours": "Planned travel time", "distance_km": "Distance from mandal HQ",
                 "log_qty": "Load size", "month": "Month (season)"}
WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]


def _features(df: pd.DataFrame) -> pd.DataFrame:
    X = pd.DataFrame(index=df.index)
    X["commodity"] = df["commodity"]
    X["source_id"] = df["source_id"]
    X["vehicle"] = df["vehicle"]
    X["project"] = df["project"].fillna("Unknown")
    X["weekday"] = df["dispatch_time"].dt.dayofweek.map(lambda d: WEEKDAYS[int(d)])
    X["planned_hours"] = df["planned_hours"].astype(float)
    X["distance_km"] = df["distance_km"].astype(float)
    X["log_qty"] = np.log1p(df["quantity"].fillna(0).astype(float))
    X["month"] = df["dispatch_time"].dt.month.astype(float)
    return X


def _pipeline():
    from sklearn.compose import ColumnTransformer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler
    pre = ColumnTransformer([
        ("cat", OneHotEncoder(handle_unknown="ignore", min_frequency=5), CAT_FEATURES),
        ("num", StandardScaler(), NUM_FEATURES),
    ])
    return Pipeline([("pre", pre), ("lr", LogisticRegression(max_iter=2000, C=1.0))])


MAX_TRAIN_ROWS = 60000  # a random sample this size trains as well as the full history, in seconds instead of a minute


def _sample(d: pd.DataFrame, n: int = MAX_TRAIN_ROWS) -> pd.DataFrame:
    return d.sample(n, random_state=0).sort_values("dispatch_time") if len(d) > n else d


def _train(df: pd.DataFrame) -> dict:
    """Train on finished history (delivered, or already overdue), test on the newest 20% it has not seen."""
    import warnings
    from sklearn.metrics import accuracy_score, precision_score, recall_score, roc_auc_score
    warnings.filterwarnings("ignore", message="Unknown solver options")
    hist = df[df["delivered"] | (df["status"] == "Delayed")].sort_values("dispatch_time")
    y = hist["late"].astype(int)
    info = {"trained_on": int(len(hist)), "late_share_pct": round(float(y.mean() * 100), 1) if len(hist) else None,
            "method": "Logistic regression on the delivery history in the movement file",
            "features": [FEATURE_LABEL[f] for f in CAT_FEATURES + NUM_FEATURES]}
    if len(hist) < 60 or y.nunique() < 2:
        info.update({"ready": False, "reason": "Not enough finished deliveries (with both on-time and late cases) to train a model yet. "
                     "Risk is shown from the past late rate of the same project and commodity instead."})
        return info
    cut = int(len(hist) * 0.8)
    train, test = _sample(hist.iloc[:cut]), _sample(hist.iloc[cut:], MAX_TRAIN_ROWS // 4)
    metrics = None
    if train["late"].nunique() == 2 and len(test) >= 20:
        m = _pipeline().fit(_features(train), train["late"].astype(int))
        p = m.predict_proba(_features(test))[:, 1]
        pred, yt = (p >= 0.5).astype(int), test["late"].astype(int)
        metrics = {
            "accuracy_pct": round(accuracy_score(yt, pred) * 100, 1),
            "late_caught_pct": round(recall_score(yt, pred, zero_division=0) * 100, 1),
            "late_warnings_correct_pct": round(precision_score(yt, pred, zero_division=0) * 100, 1),
            "auc": round(float(roc_auc_score(yt, p)), 3) if yt.nunique() == 2 else None,
            "always_on_time_accuracy_pct": round(float((yt == 0).mean() * 100), 1),
            "tested_on": int(len(test)),
            "test_period": f"{test['dispatch_time'].min():%d %b %Y} – {test['dispatch_time'].max():%d %b %Y}",
        }
    fit_on = _sample(hist)
    model = _pipeline().fit(_features(fit_on), fit_on["late"].astype(int))
    info.update({"ready": True, "model": model, "metrics": metrics,
                 "meets_target": bool(metrics and metrics["accuracy_pct"] >= TARGETS["prediction_accuracy_pct"])})
    return info


def _rate_lookup(hist: pd.DataFrame) -> dict:
    """Past late rate for each value of each feature, used to phrase the reasons."""
    out = {}
    X = _features(hist)
    for f in CAT_FEATURES:
        g = hist["late"].groupby(X[f]).agg(["mean", "count"])
        out[f] = {k: (round(v["mean"] * 100), int(v["count"])) for k, v in g.iterrows()}
    out["_overall"] = round(float(hist["late"].mean() * 100)) if len(hist) else 0
    out["_source_names"] = hist.groupby("source_id")["source_name"].first().to_dict() if len(hist) else {}
    return out


def _explain(model, X: pd.DataFrame, rates: dict, top: int = 3) -> list[list[str]]:
    """Top reasons pushing each prediction towards 'late', in plain words."""
    pre, lr = model.named_steps["pre"], model.named_steps["lr"]
    Xt = pre.transform(X)
    Xt = Xt.toarray() if hasattr(Xt, "toarray") else np.asarray(Xt)
    contrib = Xt * lr.coef_[0]
    names = pre.get_feature_names_out()
    reasons = []
    for i in range(len(X)):
        idx = np.argsort(-contrib[i])[:top]
        r = []
        for j in idx:
            if contrib[i, j] <= 0.15:
                continue
            kind, _, rest = names[j].partition("__")
            if kind == "cat":
                f = next((c for c in CAT_FEATURES if rest.startswith(c + "_")), None)
                if not f:
                    continue
                val = X.iloc[i][f]
                pct, n = rates.get(f, {}).get(val, (None, 0))
                src = rates.get("_source_names", {}).get(val) or val
                label = {"vehicle": f"Vehicle {val}", "source_id": f"Supplier {src}", "project": f"{val} project",
                         "commodity": val, "weekday": f"Dispatched on {val}"}[f]
                r.append(f"{label}: late on {pct}% of {n:,} past trips" if pct is not None and n else label)
            else:
                f = rest
                val = X.iloc[i][f]
                if f == "planned_hours":
                    r.append(f"Long route ({val:.0f} h planned)")
                elif f == "distance_km":
                    r.append(f"Far from mandal HQ ({val:.0f} km)")
                elif f == "month":
                    r.append("Season: deliveries this month are often late")
                elif f == "log_qty":
                    r.append("Large load")
        reasons.append(r)
    return reasons


# ---------------------------------------------------------------- stock at each AWC

def _stock(df: pd.DataFrame, as_of: datetime) -> pd.DataFrame:
    """Days of stock left for each AWC and commodity, from the last receipt and the usual gap between deliveries."""
    cols = ["awc_id", "commodity", "unit", "qty", "awc_received_time", "cycle_days", "days_left", "stock_status",
            "next_movement_id", "next_eta", "next_status", "next_risk", "days_to_next", "runs_out_before_next"]
    d = df[df["delivered"]].sort_values("awc_received_time")
    if d.empty:
        return pd.DataFrame(columns=cols)
    gaps = d.groupby(["awc_id", "commodity"])["dispatch_time"].diff().dt.total_seconds() / 86400
    cycle = gaps.groupby(d["commodity"]).median().fillna(30).clip(7, 45).to_dict()
    qty = d["received_qty"].fillna(d["quantity"])
    usual = qty.groupby([d["awc_id"], d["commodity"]]).transform("median").replace(0, np.nan)
    d = d.assign(qty=qty, usual=usual)
    last = d.groupby(["awc_id", "commodity"]).tail(1).copy()
    cyc = last["commodity"].map(cycle).fillna(30)
    covers = cyc * (last["qty"] / last["usual"]).fillna(1).clip(0, 3) + cyc * BUFFER_SHARE
    last["cycle_days"] = cyc
    last["days_left"] = np.round(covers - (as_of - last["awc_received_time"]).dt.total_seconds() / 86400, 1)
    last["stock_status"] = np.select([last["days_left"] <= 0, last["days_left"] <= LOW_STOCK_DAYS], ["Out of stock", "Low"], "OK")

    # Next shipment on its way for the same AWC and commodity.
    open_ = df[~df["delivered"]].copy()
    open_["eta"] = open_["expected_delivery"] + pd.to_timedelta(open_["expected_delay_hours"].fillna(0), unit="h")
    open_.loc[open_["status"] == "Delayed", "eta"] = pd.Timestamp(as_of) + pd.to_timedelta(
        open_.loc[open_["status"] == "Delayed", "expected_delay_hours"].fillna(24), unit="h")
    nxt = open_.sort_values("eta").groupby(["awc_id", "commodity"]).head(1)[
        ["awc_id", "commodity", "movement_id", "eta", "status", "delay_risk"]].rename(
        columns={"movement_id": "next_movement_id", "eta": "next_eta", "status": "next_status", "delay_risk": "next_risk"})
    last = last.merge(nxt, on=["awc_id", "commodity"], how="left")
    days_to_next = (last["next_eta"] - pd.Timestamp(as_of)).dt.total_seconds() / 86400
    last["days_to_next"] = np.round(days_to_next, 1)
    last["runs_out_before_next"] = last["days_left"] < days_to_next.fillna(np.inf)
    return last[cols]


# ---------------------------------------------------------------- alerts

def late_text(hours: float) -> str:
    """'10 hours late' under two days, otherwise in days."""
    return f"{hours:.0f} hours late" if hours < 48 else f"{hours / 24:.0f} days late"


def _escalate(hours: float) -> str:
    if hours < 24:
        return ROLES["SUPERVISOR"]
    if hours < 72:
        return ROLES["BCA"]
    if hours < 168:
        return ROLES["DCDA"]
    return ROLES["STATE"]


def _alerts(df: pd.DataFrame, stock: pd.DataFrame, as_of: datetime) -> list[dict]:
    alerts = []
    people = lambda r: int(r.get(COMMODITY_PEOPLE.get(r["commodity"], "total")) or 0)
    base = lambda r: {"commodity": r["commodity"], "district": r["district"], "icds_project": r["project"],
                      "sector": r["sector"], "anganwadi_id": r["awc_id"], "anganwadi_name": r["awc_name"],
                      "affected_beneficiaries": people(r), "status": "Active", "is_demo": r["data_source"] == "demo"}
    ts = lambda t: pd.Timestamp(t).strftime("%Y-%m-%d %H:%M:%S") if pd.notna(t) else as_of.strftime("%Y-%m-%d %H:%M:%S")

    compound_keys = set()
    s = stock.merge(df.drop_duplicates("awc_id")[["awc_id", "awc_name", "district", "project", "sector", "total", "women",
                                                    "child_6m_3", "data_source"]], on="awc_id", how="left")
    for r in s[(s["days_left"] <= LOW_STOCK_DAYS) & s["runs_out_before_next"]].to_dict("records"):
        late_next = r.get("next_status") == "Delayed" or (r.get("next_risk") or 0) >= HIGH_RISK
        if pd.notna(r.get("next_movement_id")) and late_next:
            compound_keys.add((r["awc_id"], r["commodity"]))
            alerts.append({**base(r), "alert_id": f"ALT-COMPOUND-{r['next_movement_id']}", "alert_type": "COMPOUND_DELAY_STOCKOUT",
                           "severity": "Critical", "shipment_id": r["next_movement_id"],
                           "problem": f"{r['commodity']} at {r['awc_name']} " + ("has run out" if r['days_left'] <= 0.5 else f"runs out in {r['days_left']:.0f} days") + ", and the next shipment "
                                      f"{r['next_movement_id']} is {'already delayed' if r['next_status'] == 'Delayed' else 'likely to be late'}.",
                           "days_of_stock_remaining": max(float(r["days_left"]), 0.0), "delay_risk_score": round(float(r["next_risk"]), 2) if r.get("next_status") == "On Time" and pd.notna(r.get("next_risk")) else None,
                           "recommended_action": "Expedite the shipment and send buffer stock from the nearest centre or stock point.",
                           "responsible_role": ROLES["BCA"], "created_at": ts(as_of)})
        else:
            out = r["days_left"] <= 0
            alerts.append({**base(r), "alert_id": f"ALT-STOCKOUT-{r['awc_id']}-{r['commodity'].replace(' ', '').replace('.', '')}",
                           "alert_type": "STOCKOUT", "severity": "Critical" if out else "High", "shipment_id": r.get("next_movement_id") if pd.notna(r.get("next_movement_id")) else None,
                           "problem": (f"{r['commodity']} at {r['awc_name']} is {'out of stock' if out else f'down to about {r['days_left']:.0f} days of stock'}"
                                       + (", and nothing has been dispatched." if pd.isna(r.get("next_movement_id")) else f"; the next shipment arrives in about {r['days_to_next']:.0f} days.")),
                           "days_of_stock_remaining": max(float(r["days_left"]), 0.0), "delay_risk_score": None,
                           "recommended_action": "Raise the indent now and dispatch before stock runs out.",
                           "responsible_role": ROLES["BCA"], "created_at": ts(as_of)})

    open_ = df[~df["delivered"]]
    for r in open_[open_["status"] == "Delayed"].to_dict("records"):
        if (r["awc_id"], r["commodity"]) in compound_keys:
            continue
        h = float(r["hours_late"])
        alerts.append({**base(r), "alert_id": f"ALT-DELIVERY-{r['movement_id']}", "alert_type": "DELIVERY_DELAY",
                       "severity": "Critical" if h >= 72 else ("High" if h >= 24 else "Medium"), "shipment_id": r["movement_id"],
                       "problem": f"{r['commodity']} shipment {r['movement_id']} to {r['awc_name']} is {late_text(h)} ({r['current_stage']}).",
                       "days_of_stock_remaining": None, "delay_risk_score": None, "hours_late": h,
                       "recommended_action": f"Call the transporter (vehicle {r['vehicle']}) and confirm a new delivery time.",
                       "responsible_role": _escalate(h), "created_at": ts(r["expected_delivery"])})
    for r in open_[(open_["status"] == "On Time") & (open_["delay_risk"] >= MEDIUM_RISK)].to_dict("records"):
        if (r["awc_id"], r["commodity"]) in compound_keys:
            continue
        alerts.append({**base(r), "alert_id": f"ALT-PREDICTED-{r['movement_id']}", "alert_type": "PREDICTED_DELAY",
                       "severity": "High" if r["delay_risk"] >= HIGH_RISK else "Medium", "shipment_id": r["movement_id"],
                       "problem": f"{r['commodity']} shipment {r['movement_id']} to {r['awc_name']} is on time now but has a "
                                  f"{r['delay_risk'] * 100:.0f}% chance of arriving late. " + "; ".join(r.get("risk_reasons") or []),
                       "days_of_stock_remaining": None, "delay_risk_score": round(float(r["delay_risk"]), 2),
                       "recommended_action": "Check with the driver before the expected time; arrange a backup vehicle if needed.",
                       "responsible_role": ROLES["SUPERVISOR"], "created_at": ts(r["dispatch_time"])})

    recent = df[df["delivered"] & (df["awc_received_time"] >= pd.Timestamp(as_of) - pd.Timedelta(days=30))]
    short = recent[recent["received_qty"].notna() & (recent["received_qty"] < recent["quantity"] * 0.95)]
    for r in short.to_dict("records"):
        gap = r["quantity"] - r["received_qty"]
        alerts.append({**base(r), "alert_id": f"ALT-SHORT-{r['movement_id']}", "alert_type": "SHORT_DELIVERY",
                       "severity": "High" if gap >= r["quantity"] * 0.15 else "Medium", "shipment_id": r["movement_id"],
                       "problem": f"{r['awc_name']} received {r['received_qty']:g} {r['unit']} of {r['commodity']} against {r['quantity']:g} dispatched "
                                  f"({gap:g} {r['unit']} short).",
                       "days_of_stock_remaining": None, "delay_risk_score": None,
                       "recommended_action": "Verify with the AWW and recover the shortfall from the supplier.",
                       "responsible_role": ROLES["BCA"], "created_at": ts(r["awc_received_time"])})
    stalled = recent[recent["distributed_qty"].notna() & (recent["distributed_qty"] < recent["received_qty"].fillna(recent["quantity"]) * 0.6)]
    for r in stalled.to_dict("records"):
        got = r["received_qty"] if pd.notna(r["received_qty"]) else r["quantity"]
        alerts.append({**base(r), "alert_id": f"ALT-BENEFICIARY-{r['movement_id']}", "alert_type": "BENEFICIARY_INTERRUPTION",
                       "severity": "High", "shipment_id": r["movement_id"],
                       "problem": f"Only {r['distributed_qty']:g} of {got:g} {r['unit']} of {r['commodity']} at {r['awc_name']} has reached beneficiaries.",
                       "days_of_stock_remaining": None, "delay_risk_score": None,
                       "recommended_action": "Supervisor to visit the centre and check distribution to beneficiaries.",
                       "responsible_role": ROLES["SUPERVISOR"], "created_at": ts(r["awc_received_time"])})
    order = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
    alerts.sort(key=lambda a: (order.get(a["severity"], 9), -(a.get("affected_beneficiaries") or 0)))
    return alerts


# ---------------------------------------------------------------- build everything once per data change

def _key(source: str):
    from routers import receipts
    # Worker confirmations change both views; the movement file changes the main one.
    paths = [receipts.RECEIPTS_DB] + ([] if source == "department" else [movements_path()])
    stamps = []
    for p in paths:
        st = os.stat(p) if os.path.exists(p) else None
        stamps += [p, st.st_mtime if st else None, st.st_size if st else None]
    return (*stamps, db_engine._db_version, os.environ.get("LASTMILE_AS_OF"))


def memo(st: dict, key, fn):
    """Keep a result until the data changes (a new state replaces the memo with it)."""
    m = st.setdefault("_memo", {})
    if key not in m:
        m[key] = fn()
    return m[key]


def _disk_path(source: str) -> str:
    return os.path.join(DATA_DIR, ".cache", f"supply_state_{source}.pkl")


DISK_CACHE = os.environ.get("LASTMILE_DISK_CACHE", "1") == "1"  # tests switch it off


def _load_disk(source: str, k):
    """The engine built on an earlier start, if the data has not changed since."""
    import pickle
    if not DISK_CACHE:
        return None
    try:
        with open(_disk_path(source), "rb") as fh:
            saved_key, st = pickle.load(fh)
        return st if saved_key == k else None
    except Exception:
        return None


def _save_disk(source: str, k, st: dict):
    import pickle
    if not DISK_CACHE:
        return
    try:
        os.makedirs(os.path.dirname(_disk_path(source)), exist_ok=True)
        tmp = _disk_path(source) + ".tmp"
        with open(tmp, "wb") as fh:
            pickle.dump((k, {x: v for x, v in st.items() if x != "_memo"}), fh, protocol=pickle.HIGHEST_PROTOCOL)
        os.replace(tmp, _disk_path(source))
    except Exception as e:  # a cache, never required
        print("Supply engine cache not saved:", e)


def _code_version() -> str:
    """Fingerprint of this file, so results saved by older code are not reused after an update."""
    import hashlib
    with open(__file__, "rb") as f:
        return hashlib.sha1(f.read()).hexdigest()[:12]


CODE_VERSION = _code_version()


def _disk_key(k):
    # The in-memory key includes the database build counter, which restarts at 0 each run;
    # on disk the database file's own timestamp stands in for it.
    db = os.path.join(DATA_DIR, "lastmile.db")
    return (k[:-2], os.path.getmtime(db) if os.path.exists(db) else None, k[-1], MAX_TRAIN_ROWS, CODE_VERSION)


def state(source: str = "movements") -> dict:
    source = _source(source)
    with _lock:
        k = _key(source)
        hit = _cache.get(source)
        if not hit or hit[0] != k:
            dk = _disk_key(k)
            st = _load_disk(source, dk)
            if st is None:
                st = _build(source)
                st["source"] = source
                _save_disk(source, dk, st)
            _cache[source] = (k, st)
        return _cache[source][1]


def _build(source: str = "movements") -> dict:
    df = _read(source)
    if df.empty:
        return {"empty": True, "df": df, "stock": pd.DataFrame(), "alerts": [], "model": {"ready": False, "reason": "No movement data loaded."},
                "as_of": datetime.now(IST).replace(tzinfo=None), "as_of_is_last_record": False}
    as_of, stale = _as_of(df)
    info = _awc_info(df["awc_id"])
    df = df.merge(info, on="awc_id", how="left")
    df["awc_name"] = df["awc_name"].fillna("AWC " + df["awc_id"])
    for c in ("district", "project"):
        df[c] = df[c].fillna("Not in AWC master")
    df["sector"] = df["sector_name"].where(df["sector_name"].notna() & (df["sector_name"] != ""), df["row_sector"])
    df["sector"] = df["sector"].replace("", "Sector not mapped").fillna("Sector not mapped")
    for c in ("women", "child_6m_3", "children", "total"):
        df[c] = df[c].fillna(0).astype(int)
    df["distance_km"] = df["mandal_distance_km"].fillna(df["mandal_distance_km"].median()).fillna(5).clip(0, 60)
    df = _status(df, as_of)
    # Month label worked out once: formatting 8 lakh dates on every filtered request took several seconds.
    df["dispatch_month"] = df["dispatch_time"].dt.to_period("M").astype(str)

    model = _train(df)
    hist = df[df["delivered"] | (df["status"] == "Delayed")]
    rates = _rate_lookup(hist)
    df["delay_risk"] = np.nan
    df["risk_reasons"] = [[] for _ in range(len(df))]
    open_on_time = df.index[df["status"] == "On Time"]
    if model["ready"]:
        df["delay_risk"] = model["model"].predict_proba(_features(df))[:, 1]
        if len(open_on_time):
            reasons = _explain(model["model"], _features(df.loc[open_on_time]), rates)
            df.loc[open_on_time, "risk_reasons"] = pd.Series(reasons, index=open_on_time)
    else:
        grp = hist.groupby(["project", "commodity"])["late"].mean()
        df["delay_risk"] = [grp.get((p, c), rates["_overall"] / 100) for p, c in zip(df["project"], df["commodity"])]
    df.loc[df["status"] == "Delayed", "delay_risk"] = 1.0
    df["delay_risk"] = df["delay_risk"].astype(float).round(3)
    df["delay_risk_level"] = np.select([df["delay_risk"] >= HIGH_RISK, df["delay_risk"] >= MEDIUM_RISK], ["High", "Medium"], "Low")
    typical_late = hist.loc[hist["late"], "hours_late"].groupby(hist["project"]).median()
    df["expected_delay_hours"] = np.round(df["delay_risk"] * df["project"].map(typical_late).fillna(24), 1)

    stock = _stock(df, as_of)
    alerts = _alerts(df, stock, as_of)
    return {"empty": False, "df": df, "stock": stock, "alerts": alerts, "model": model, "rates": rates,
            "as_of": as_of, "as_of_is_last_record": stale}


def warm():
    """Build everything the first pages need in the background at start-up, so no page waits for it."""
    steps = [
        lambda: state(),
        lambda: hierarchy(source="movements", authorization=None),
        lambda: overview(None, None, None, None, None, None, source="movements", authorization=None),
    ]
    from routers import planning_data, receipts, suppliers
    steps += [receipts.bskit_rows_with_aww, planning_data.monthly, suppliers.suppliers]
    started = datetime.now()
    print("Preparing the department data (about 1-2 minutes). Pages stay slow until this finishes.", flush=True)
    for step in steps:
        try:
            step()
        except Exception as e:  # never block start-up
            print("Warm-up step skipped:", e)
    print(f"LastMile AI is ready ({(datetime.now() - started).seconds} s).", flush=True)


# ---------------------------------------------------------------- scope (officials see only their area)

def scope_filters(authorization: Optional[str], district=None, project=None, sector=None, awc_id=None) -> dict:
    """Merge the filters asked for with the logged-in official's area (if any). An official cannot widen it."""
    from routers import auth
    official = auth.official_from_header(authorization)
    f = {"district": district, "project": project, "sector": sector, "awc_id": awc_id}
    if official:
        for k in ("district", "project", "sector"):
            if official.get(k):
                if f[k] and f[k].lower() != official[k].lower():
                    raise HTTPException(status_code=403, detail=f"Your login covers {official['scope_label']} only")
                f[k] = official[k]
    return {k: v for k, v in f.items() if v}


def awc_area(awc_id: str) -> dict:
    """District, project and sector of one AWC, as the supply screens see it."""
    st = state()
    if not st["empty"]:
        hit = st["df"][st["df"]["awc_id"] == str(awc_id).strip()]
        if len(hit):
            r = hit.iloc[0]
            return {"district": r["district"], "project": r["project"], "sector": r["sector"]}
    rows = db_engine.query("SELECT district, project, COALESCE(sector_name, block) AS sector FROM awc WHERE awc_id = ?", (str(awc_id).strip(),))
    return rows[0] if rows else {}


def apply(df: pd.DataFrame, district=None, project=None, sector=None, awc_id=None, commodity=None, status=None, **_) -> pd.DataFrame:
    if district:
        df = df[df["district"].str.lower() == district.lower()]
    if project:
        df = df[df["project"].str.lower() == project.lower()]
    if sector:
        df = df[df["sector"].str.lower() == sector.lower()]
    if awc_id:
        df = df[df["awc_id"] == str(awc_id).strip()]
    if commodity:
        df = df[df["commodity"].str.lower() == norm_commodity(commodity).lower()]
    if status:
        df = df[df["status"].str.lower() == status.lower()]
    return df


def filter_alerts(alerts: list, district=None, project=None, sector=None, awc_id=None, commodity=None, alert_type=None, severity=None, **_):
    out = alerts
    for key, val in (("district", district), ("icds_project", project), ("sector", sector)):
        if val:
            out = [a for a in out if str(a.get(key) or "").lower() == val.lower()]
    if awc_id:
        out = [a for a in out if a.get("anganwadi_id") == str(awc_id).strip()]
    if commodity:
        out = [a for a in out if a.get("commodity", "").lower() == norm_commodity(commodity).lower()]
    if alert_type:
        out = [a for a in out if a.get("alert_type") == alert_type]
    if severity:
        out = [a for a in out if a.get("severity", "").lower() == severity.lower()]
    return out


# ---------------------------------------------------------------- shaping for the screens

def _iso(t):
    return pd.Timestamp(t).isoformat() if pd.notna(t) else None


def shipment_dict(r: dict) -> dict:
    mls = r["source_type"] == "MLS Point"
    journey = [{"time": _iso(r["dispatch_time"]), "stage": r["source_type"], "event": f"Dispatched from {r['source_name']}", "done": True}]
    if mls:
        fp = pd.notna(r["fp_received_time"])
        journey.append({"time": _iso(r["fp_received_time"]), "stage": "FP Shop",
                        "event": f"Received at FP Shop {r['fp_shop_id'] or ''}".strip() if fp else "FP Shop (pending)", "done": bool(fp)})
    got = bool(r["delivered"])
    journey.append({"time": _iso(r["awc_received_time"] if got else r["expected_delivery"]), "stage": "AWC Delivery",
                    "event": "Received at AWC" + (f" ({r['hours_late']:.0f} h late)" if got and r["arrived_late"] else "") if got
                    else ("AWC delivery overdue" if r["status"] == "Delayed" else "AWC delivery (expected)"), "done": got})
    dist = pd.notna(r["distributed_qty"])
    journey.append({"time": None, "stage": "Beneficiary Distribution",
                    "event": f"Distributed {r['distributed_qty']:g} {r['unit']}" if dist else "Beneficiary distribution (pending)", "done": bool(dist)})
    for j in journey:
        if not j["done"]:
            j["active"] = True
            break
    return {
        "shipment_id": r["movement_id"], "is_demo": r["data_source"] == "demo", "commodity": r["commodity"],
        "source_type": r["source_type"], "source_id": r["source_id"], "source_name": r["source_name"],
        "fp_shop_id": r["fp_shop_id"] or None,
        "destination_type": "Anganwadi Centre", "destination_id": r["awc_id"], "destination_name": r["awc_name"],
        "quantity": float(r["quantity"]) if pd.notna(r["quantity"]) else None, "unit": r["unit"],
        "received_qty": float(r["received_qty"]) if pd.notna(r["received_qty"]) else None,
        "distributed_qty": float(r["distributed_qty"]) if pd.notna(r["distributed_qty"]) else None,
        "vehicle_id": r["vehicle"], "dispatch_time": _iso(r["dispatch_time"]), "expected_delivery": _iso(r["expected_delivery"]),
        "actual_delivery": _iso(r["awc_received_time"]), "current_stage": r["current_stage"],
        "status": r["status"], "internal_status": r["internal_status"], "hours_late": float(r["hours_late"]) if pd.notna(r["hours_late"]) else None,
        "delay_risk": float(r["delay_risk"]), "delay_risk_level": r["delay_risk_level"],
        "risk_reasons": r.get("risk_reasons") or [], "expected_delay_hours": float(r["expected_delay_hours"]),
        "last_updated": _iso(max(t for t in (r["dispatch_time"], r["fp_received_time"], r["awc_received_time"]) if pd.notna(t))),
        "current_latitude": float(r["lat"]) if pd.notna(r.get("lat")) else None,
        "current_longitude": float(r["lon"]) if pd.notna(r.get("lon")) else None,
        "location_note": "Destination centre (no GPS feed connected)",
        "district": r["district"], "state": "Andhra Pradesh", "icds_project": r["project"], "sector": r["sector"],
        "anganwadi_id": r["awc_id"],
        "movement_flow": [{"MLS Point": r["source_id"], "FP Shop": r["fp_shop_id"], "Anganwadi Centre": r["awc_id"]}] if mls
        else [{"Stock Point": r["source_id"], "Anganwadi Centre": r["awc_id"]}],
        "journey": journey,
    }


def kpis(df: pd.DataFrame) -> dict:
    delivered = int(df["delivered"].sum())
    delayed = int((df["status"] == "Delayed").sum())
    on_time_open = int((df["status"] == "On Time").sum())
    due = delivered + delayed
    on_time_delivered = int((df["delivered"] & ~df["arrived_late"]).sum())
    return {
        "total_shipments": int(len(df)), "active_shipments": on_time_open + delayed,
        "on_time": on_time_open, "delayed": delayed, "delivered": delivered,
        "delivered_on_time": on_time_delivered, "delivered_late": delivered - on_time_delivered,
        "on_time_delivery_pct": round(on_time_delivered / due * 100, 1) if due else None,
        "receipt_tracked_pct": round(delivered / due * 100, 1) if due else None,
        "high_delay_risk": int(((df["status"] == "On Time") & (df["delay_risk"] >= HIGH_RISK)).sum()),
        "avg_hours_late": round(float(df.loc[df["late"], "hours_late"].mean()), 1) if df["late"].any() else 0.0,
        "awcs": int(df["awc_id"].nunique()),
        "short_deliveries": int((df["received_qty"].notna() & (df["received_qty"] < df["quantity"] * 0.95)).sum()),
    }


def data_note(st: dict) -> dict:
    df = st["df"]
    source = st.get("source", "movements")
    demo = bool(len(df)) and bool((df["data_source"] == "demo").all())
    label = SOURCES.get(source, SOURCES["movements"]) + " with worker confirmations"
    return {
        "source": source,
        "as_of": st["as_of"].isoformat(timespec="minutes"),
        "as_of_is_last_record": st["as_of_is_last_record"],
        "is_demo": demo,
        "data_source": label,
        "file": "commodity_inventory_bskit.csv.gz + worker confirmations" if source == "department" else MOVEMENTS_FILE,
        "rows": int(len(df)),
        "assumptions": [f"No expected delivery time in these records: a delivery counts as late after {DEPARTMENT_DELIVERY_HOURS} hours "
                        "(the supervisor escalation point)."],
    }


def _need(st):
    if st["empty"]:
        if st.get("source") == "department":
            raise HTTPException(status_code=404, detail="No department delivery records loaded. Upload them in the Data Manager (Delivery records).")
        raise HTTPException(status_code=404, detail="No supply movement data loaded. Upload it in the Data Manager (Supply movements).")


# ---------------------------------------------------------------- endpoints

LEVELS = ["state", "district", "project", "sector", "awc"]
CHILD = {"state": "district", "district": "project", "project": "sector", "sector": "awc_id", "awc": None}


@router.get("/overview")
def overview(district: Optional[str] = None, project: Optional[str] = None, sector: Optional[str] = None,
             awc_id: Optional[str] = None, commodity: Optional[str] = None, month: Optional[str] = Query(None, description="YYYY-MM; default: all months"),
             source: str = Query("movements", description="movements (movement file) or department (delivery records + worker confirmations)"), authorization: Optional[str] = Header(default=None)):
    """KPIs, status split, stock and the next level down for any point in State → District → Project → Sector → AWC."""
    st = state(source)
    _need(st)
    f = scope_filters(authorization, district, project, sector, awc_id)
    level = "awc" if f.get("awc_id") else "sector" if f.get("sector") else "project" if f.get("project") else "district" if f.get("district") else "state"
    return memo(st, ("overview", tuple(sorted(f.items())), commodity, month), lambda: _overview(st, f, level, commodity, month))


def _overview(st: dict, f: dict, level: str, commodity: Optional[str], month: Optional[str]) -> dict:
    df = apply(st["df"], **f, commodity=commodity)
    months = sorted(df["dispatch_month"].dropna().unique().tolist())
    if month:
        df = df[df["dispatch_month"] == month]
    alerts = filter_alerts(st["alerts"], **f, commodity=commodity)

    stock = st["stock"]
    if len(stock):
        stock = stock[stock["awc_id"].isin(set(apply(st["df"], **f)["awc_id"]))]
        if commodity:
            stock = stock[stock["commodity"] == norm_commodity(commodity)]

    children = []
    ck = CHILD[level]
    if ck:
        crit = {}
        for a in alerts:
            if a["severity"] == "Critical":
                k = {"district": a["district"], "project": a["icds_project"], "sector": a["sector"], "awc_id": a["anganwadi_id"]}[ck]
                crit[k] = crit.get(k, 0) + 1
        low = stock[stock["stock_status"] != "OK"].merge(st["df"].drop_duplicates("awc_id")[["awc_id", "district", "project", "sector"]],
                                                         on="awc_id") if len(stock) else pd.DataFrame(columns=[ck])
        low_n = low.groupby(ck).size().to_dict() if len(low) else {}
        for key, g in df.groupby(ck):
            k = kpis(g)
            row = {"key": key, "name": g["awc_name"].iloc[0] if ck == "awc_id" else key, **k,
                   "critical_alerts": crit.get(key, 0), "stock_low_or_out": int(low_n.get(key, 0))}
            if ck == "awc_id":
                row.update({"awc_id": key, "sector": g["sector"].iloc[0], "beneficiaries": int(g["total"].iloc[0])})
            children.append(row)
        children.sort(key=lambda r: (r["on_time_delivery_pct"] if r["on_time_delivery_pct"] is not None else 101, -r["delayed"]))

    by_comm = []
    for c in COMMODITIES + sorted(set(df["commodity"]) - set(COMMODITIES)):
        g = df[df["commodity"] == c]
        if not len(g):
            continue
        sc = stock[stock["commodity"] == c] if len(stock) else stock
        by_comm.append({"commodity": c, "flow": "MLS Point → FP Shop → AWC" if c in MLS_ITEMS else "Stock Point → AWC",
                        **{k: v for k, v in kpis(g).items() if k in ("total_shipments", "delivered", "delayed", "on_time", "on_time_delivery_pct", "high_delay_risk")},
                        "stock_ok": int((sc["stock_status"] == "OK").sum()) if len(sc) else 0,
                        "stock_low": int((sc["stock_status"] == "Low").sum()) if len(sc) else 0,
                        "stock_out": int((sc["stock_status"] == "Out of stock").sum()) if len(sc) else 0})

    trend = []
    full = apply(st["df"], **f, commodity=commodity)
    for m, g in full.groupby("dispatch_month"):
        k = kpis(g)
        trend.append({"month": m, "label": pd.Timestamp(m + "-01").strftime("%b %Y"), "on_time_delivery_pct": k["on_time_delivery_pct"],
                      "delivered": k["delivered"], "delayed": k["delayed"], "shipments": k["total_shipments"]})

    sev = {s: sum(1 for a in alerts if a["severity"] == s) for s in ("Critical", "High", "Medium")}
    return {
        "level": level, "child_level": {"district": "district", "project": "project", "sector": "sector", "awc_id": "awc"}.get(ck),
        "filters": f, "months": months, "month": month,
        "kpis": kpis(df), "targets": TARGETS,
        "stock": {"awc_items_tracked": int(len(stock)), "ok": int((stock["stock_status"] == "OK").sum()) if len(stock) else 0,
                  "low": int((stock["stock_status"] == "Low").sum()) if len(stock) else 0,
                  "out": int((stock["stock_status"] == "Out of stock").sum()) if len(stock) else 0,
                  "low_days": LOW_STOCK_DAYS},
        "alerts": {"total": len(alerts), **{s.lower(): n for s, n in sev.items()}},
        "by_commodity": by_comm, "children": children, "trend": trend,
        "model": model_info(st["source"])["summary"], "data": data_note(st),
    }


@router.get("/movements")
def movements(district: Optional[str] = None, project: Optional[str] = None, sector: Optional[str] = None,
              awc_id: Optional[str] = None, commodity: Optional[str] = None, status: Optional[str] = None,
              open_only: bool = False, limit: int = Query(200, ge=1, le=5000), offset: int = Query(0, ge=0),
              source: str = Query("movements", description="movements (movement file) or department (delivery records + worker confirmations)"), authorization: Optional[str] = Header(default=None)):
    """Shipments with status, stage, journey and predicted delay risk. Delayed and high-risk first."""
    st = state(source)
    _need(st)
    f = scope_filters(authorization, district, project, sector, awc_id)
    df = apply(st["df"], **f, commodity=commodity, status=status)
    if open_only:
        df = df[~df["delivered"]]
    rank = df["status"].map({"Delayed": 0, "On Time": 1, "Delivered": 2})
    df = df.assign(_r=rank, _risk=-df["delay_risk"]).sort_values(["_r", "_risk", "dispatch_time"], ascending=[True, True, False])
    page = df.iloc[offset:offset + limit]
    return {"shipments": [shipment_dict(r) for r in page.to_dict("records")], "total": int(len(df)),
            "kpis": kpis(df), "filters": f, "demo": data_note(st)["is_demo"], "data": data_note(st)}


@router.get("/movements/{movement_id}")
def movement(movement_id: str, source: str = Query("movements", description="movements (movement file) or department (delivery records + worker confirmations)"), authorization: Optional[str] = Header(default=None)):
    st = state(source)
    _need(st)
    f = scope_filters(authorization)
    df = apply(st["df"], **f)
    hit = df[df["movement_id"].str.upper() == movement_id.strip().upper()]
    if hit.empty:
        raise HTTPException(status_code=404, detail=f"Shipment '{movement_id}' not found")
    return {**shipment_dict(hit.iloc[0].to_dict()), "data": data_note(st)}


@router.get("/stock")
def stock(district: Optional[str] = None, project: Optional[str] = None, sector: Optional[str] = None,
          awc_id: Optional[str] = None, commodity: Optional[str] = None, status: Optional[str] = Query(None, description="OK, Low or Out of stock"),
          limit: int = Query(300, ge=1, le=5000), source: str = Query("movements", description="movements (movement file) or department (delivery records + worker confirmations)"), authorization: Optional[str] = Header(default=None)):
    """Days of stock left at each AWC, lowest first."""
    st = state(source)
    _need(st)
    f = scope_filters(authorization, district, project, sector, awc_id)
    awcs = st["df"].drop_duplicates("awc_id")
    awcs = apply(awcs, **f)[["awc_id", "awc_name", "district", "project", "sector"]]
    s = st["stock"].merge(awcs, on="awc_id")
    if commodity:
        s = s[s["commodity"] == norm_commodity(commodity)]
    if status:
        s = s[s["stock_status"].str.lower() == status.lower()]
    s = s.sort_values("days_left")
    rows = []
    for r in s.head(limit).to_dict("records"):
        rows.append({"awc_id": r["awc_id"], "awc_name": r["awc_name"], "district": r["district"], "project": r["project"], "sector": r["sector"],
                     "commodity": r["commodity"], "unit": r["unit"], "last_received_qty": float(r["qty"]),
                     "last_received": _iso(r["awc_received_time"]), "days_left": max(float(r["days_left"]), 0.0),
                     "stock_status": r["stock_status"], "next_shipment": r["next_movement_id"] if pd.notna(r["next_movement_id"]) else None,
                     "next_arrival": _iso(r["next_eta"]), "next_status": r["next_status"] if pd.notna(r["next_status"]) else None,
                     "runs_out_before_next": bool(r["runs_out_before_next"]) and r["days_left"] <= LOW_STOCK_DAYS})
    return {"stock": rows, "total": int(len(s)), "method": "Days left = usual gap between deliveries × (last quantity ÷ usual quantity) + carry-over buffer "
            f"({int(BUFFER_SHARE * 100)}% of the gap, an assumption) − days since it arrived. "
            "Pilot centres using the worker app report actual stock instead.", "data": data_note(st)}


def model_info(source: str = "movements") -> dict:
    st = state(source)
    m = st["model"]
    summary = {k: v for k, v in m.items() if k != "model"}
    summary["target_accuracy_pct"] = TARGETS["prediction_accuracy_pct"]
    if st["empty"]:
        return {"summary": summary}
    if m.get("ready"):
        lr = m["model"].named_steps["lr"]
        names = m["model"].named_steps["pre"].get_feature_names_out()
        coef = lr.coef_[0]
        top = []
        for j in np.argsort(-coef)[:8]:
            kind, _, rest = names[j].partition("__")
            f = next((c for c in CAT_FEATURES if rest.startswith(c + "_")), rest)
            val = rest[len(f) + 1:] if kind == "cat" else ""
            if kind == "cat" and val == "infrequent_sklearn":
                continue
            if f == "source_id" and val:
                val = f"{st['rates'].get('_source_names', {}).get(val) or val} ({val})"
            top.append({"factor": "Supplier" if f == "source_id" else FEATURE_LABEL.get(f, f), "value": val or None, "weight": round(float(coef[j]), 2)})
        summary["top_late_factors"] = top
    return {"summary": summary}


@router.get("/model")
def model(source: str = Query("movements", description="movements (movement file) or department (delivery records + worker confirmations)")):
    """How well delay prediction works on this data, against the 90% target."""
    st = state(source)
    out = model_info(source)["summary"]
    out["data"] = data_note(st) if not st["empty"] else None
    return out


class WhatIf(BaseModel):
    awc_id: str
    commodity: str
    dispatch_time: Optional[str] = None
    planned_hours: Optional[float] = None
    vehicle: Optional[str] = None
    source_id: Optional[str] = None
    quantity: Optional[float] = None
    source: str = "movements"


@router.post("/predict")
def predict(body: WhatIf):
    """Chance that a planned dispatch arrives late, with the reasons, using the model trained on this data."""
    st = state(body.source)
    _need(st)
    m = st["model"]
    comm = norm_commodity(body.commodity)
    info = _awc_info([body.awc_id.strip()])
    if info.empty:
        raise HTTPException(status_code=404, detail=f"AWC {body.awc_id} not found in the AWC master")
    a = info.iloc[0]
    hist = st["df"]
    same = hist[(hist["commodity"] == comm) & (hist["project"] == a["project"])]
    if same.empty:
        same = hist[hist["commodity"] == comm]
    dispatch = pd.Timestamp(body.dispatch_time) if body.dispatch_time else pd.Timestamp(st["as_of"])
    row = pd.DataFrame([{
        "commodity": comm, "source_id": body.source_id or (same["source_id"].mode().iloc[0] if len(same) else ""),
        "vehicle": (body.vehicle or (same["vehicle"].mode().iloc[0] if len(same) else "NOT RECORDED")).upper(),
        "project": a["project"], "dispatch_time": dispatch,
        "planned_hours": body.planned_hours or (float(same["planned_hours"].median()) if len(same) else 48.0),
        "distance_km": min(float(a["mandal_distance_km"]), 60.0) if pd.notna(a["mandal_distance_km"]) else float(hist["distance_km"].median()),
        "quantity": body.quantity or (float(same["quantity"].median()) if len(same) else 0.0),
    }])
    if m.get("ready"):
        p = float(m["model"].predict_proba(_features(row))[0, 1])
        reasons = _explain(m["model"], _features(row), st["rates"])[0]
    else:
        p = float(same["late"].mean()) if len(same) else 0.0
        reasons = ["Past late rate of this project and commodity (model not trained yet)"]
    level = "High" if p >= HIGH_RISK else "Medium" if p >= MEDIUM_RISK else "Low"
    tips = []
    if any(r.startswith("Vehicle") for r in reasons):
        tips.append("Use a different vehicle; this one has a poor record.")
    if any(r.startswith("Dispatched on") for r in reasons):
        tips.append("Dispatch on another day of the week.")
    if level != "Low":
        tips.append("Send the shipment a day early or add a buffer quantity.")
    return {"awc_id": a["awc_id"], "awc_name": a["awc_name"], "project": a["project"], "commodity": comm,
            "inputs": {k: (v.isoformat() if isinstance(v, pd.Timestamp) else v) for k, v in row.iloc[0].to_dict().items()},
            "delay_risk": round(p, 3), "delay_risk_level": level, "reasons": reasons,
            "recommendations": tips or ["Conditions look normal for this route."],
            "model_accuracy_pct": (m.get("metrics") or {}).get("accuracy_pct")}


@router.get("/hierarchy")
def hierarchy(source: str = Query("movements", description="movements (movement file) or department (delivery records + worker confirmations)"), authorization: Optional[str] = Header(default=None)):
    """State → District → Project → Sector → AWC tree for the centres in the movement data."""
    st = state(source)
    _need(st)
    f = scope_filters(authorization)
    return memo(st, ("hierarchy", tuple(sorted(f.items()))), lambda: _hierarchy_tree(st, f))


def _hierarchy_tree(st: dict, f: dict) -> dict:
    df = apply(st["df"], **f).drop_duplicates("awc_id")
    tree = {"state": "Andhra Pradesh", "districts": []}
    for d, gd in df.groupby("district"):
        dn = {"name": d, "projects": []}
        for p, gp in gd.groupby("project"):
            pn = {"name": p, "sectors": []}
            for s, gs in gp.groupby("sector"):
                pn["sectors"].append({"name": s, "awcs": [{"id": r["awc_id"], "name": r["awc_name"]} for r in gs.sort_values("awc_name").to_dict("records")]})
            dn["projects"].append(pn)
        tree["districts"].append(dn)
    return tree


@router.get("/status")
def status(source: str = Query("movements", description="movements (movement file) or department (delivery records + worker confirmations)")):
    """Which movement data the supply screens are using (demo or department) and its date."""
    st = state(source)
    if st["empty"]:
        return {"loaded": False, "is_demo": False, "data_source": "No movement data loaded", "file": MOVEMENTS_FILE}
    df = st["df"]
    return {"loaded": True, **data_note(st), "awcs": int(df["awc_id"].nunique()),
            "projects": sorted(df["project"].unique().tolist()),
            "first_dispatch": df["dispatch_time"].min().isoformat(timespec="minutes"),
            "last_dispatch": df["dispatch_time"].max().isoformat(timespec="minutes")}
