"""
routers/pay_on_proof.py — Pay-on-Proof Supplier Statements
===========================================================
Links supplier payment to proof of delivery at the Anganwadi centre.

Each dispatched delivery line gets a payment decision:

    DELIVERED            -> RELEASE   (receipt confirmed by department or AWW)
    SHORT_RECEIPT        -> PART      (release received quantity, deduct the rest)
    RECEIPT_ZERO_QTY     -> WITHHOLD  (nothing received: withhold and investigate)
    UNCONFIRMED          -> HOLD      (no proof yet: hold until the AWW confirms)

Quantities are real (department BS Kit records + AWW phone responses). No unit
rate is stored: the caller may pass ?rate=<rupees per kit> to turn quantities
into amounts. Without it, statements are in kits only.

Driver and vehicle are attributed through the supplier's sector assignment in
supplier_vehicle. Those mapping rows are marked "unverified" in the source
file, and that is reported in every statement.
"""

from typing import Optional

from fastapi import APIRouter, HTTPException, Query

from db.engine import query
from routers import receipts

router = APIRouter()

DECISION = {
    "DELIVERED": ("RELEASE", "Release payment"),
    "SHORT_RECEIPT": ("PART", "Release received quantity, deduct the shortfall"),
    "RECEIPT_ZERO_QTY": ("WITHHOLD", "Withhold and investigate: nothing received"),
    "UNCONFIRMED": ("HOLD", "Hold until the AWW confirms receipt"),
}

# Proof-of-delivery grade, by share of dispatched kits with confirmed receipt
# and share of kits confirmed missing.
GRADES = [
    ("A", "Strong proof: pay on schedule", lambda proof, missing: proof >= 95 and missing <= 2),
    ("B", "Minor gaps: pay confirmed quantities", lambda proof, missing: proof >= 80 and missing <= 5),
    ("C", "Partial proof or shortfall: verify before paying", lambda proof, missing: proof >= 60 and missing <= 10),
    ("D", "Low proof or large shortfall: check before paying", lambda proof, missing: True),
]
LARGE_SHORTFALL = "Large confirmed shortfall: pay confirmed quantities and recover the rest"


def _grade(proof_pct, missing_pct):
    for letter, meaning, rule in GRADES:
        if rule(proof_pct, missing_pct):
            if letter != "A" and proof_pct >= 60 and missing_pct > 10:
                meaning = LARGE_SHORTFALL  # proof is there; the problem is what it shows
            return {"grade": letter, "meaning": meaning}


def _pct(part, whole):
    return round(part / whole * 100, 1) if whole else 0.0


def _drivers():
    """(supplier_id, sector_id) -> driver / vehicle assignment."""
    rows = query("SELECT SupplierID, SectorID, DriverName, VehicleNumber, data_source FROM supplier_vehicle")
    return {(r["SupplierID"], r["SectorID"]): r for r in rows}


def _lines():
    """Dispatched delivery lines with payment decision and assignment."""
    drivers = _drivers()
    out = []
    for r in receipts.bskit_rows_with_aww():
        sent = int(r["DispatchQty"] or 0)
        if sent == 0 or r["delivery_status"] not in DECISION:
            continue
        status = r["delivery_status"]
        received = int(r["ReceivedQty"] or 0) if status != "UNCONFIRMED" else None
        over = received is not None and received > sent
        if over:
            received = sent  # never pay for more than was dispatched
        decision, action = DECISION[status]
        supplier_id, supplier_name = r["SupplierID"], r["SupplierName"]
        assign = drivers.get((supplier_id, r["SectorID"]), {})
        out.append({
            "supplier_id": supplier_id,
            "supplier_name": supplier_name,
            "awc_id": r["AWCID"],
            "item": r.get("ItemType"),
            "batch": r.get("MonthYear"),
            "line_id": f"{r['AWCID']}|{r.get('ItemType')}|{r.get('MonthYear')}",
            "awc_name": r["AWCName"],
            "sector": r["Sector"],
            "project": r["ProjectName"],
            "driver": assign.get("DriverName"),
            "vehicle": assign.get("VehicleNumber"),
            "assignment_source": assign.get("data_source"),
            "dispatch_date": (r["dispatch_dt"] or "")[:10],
            "kits_dispatched": sent,
            "kits_confirmed": received if decision in ("RELEASE", "PART") else 0,
            "kits_missing": (sent - received) if decision in ("PART", "WITHHOLD") else 0,
            "kits_on_hold": sent if decision == "HOLD" else 0,
            "proof": r.get("confirmed_by") or ("Department receipt" if status != "UNCONFIRMED" else "None yet"),
            "status": status,
            "decision": decision,
            "action": action,
            "over_receipt": over,
        })
    return out


def _totals(lines, rate: Optional[float]):
    sent = sum(l["kits_dispatched"] for l in lines)
    confirmed = sum(l["kits_confirmed"] for l in lines)
    missing = sum(l["kits_missing"] for l in lines)
    hold = sum(l["kits_on_hold"] for l in lines)
    totals = {
        "deliveries": len(lines),
        "kits_dispatched": sent,
        "kits_release": confirmed,
        "kits_deduct": missing,
        "kits_hold": hold,
        "proof_of_delivery_pct": _pct(confirmed + missing, sent),
        "confirmed_missing_pct": _pct(missing, sent),
        "awcs_without_proof": sum(1 for l in lines if l["decision"] == "HOLD"),
    }
    if rate is not None:
        totals["amounts"] = {
            "rate_per_kit": rate,
            "invoiced": round(sent * rate, 2),
            "release": round(confirmed * rate, 2),
            "hold": round(hold * rate, 2),
            "deduct": round(missing * rate, 2),
        }
    return totals


def _group(lines, key, label_keys):
    groups = {}
    for l in lines:
        groups.setdefault(l[key] or "Unassigned", []).append(l)
    out = []
    for name, ls in groups.items():
        t = _totals(ls, None)
        out.append({key: name, **{k: ls[0][k] for k in label_keys}, **t})
    out.sort(key=lambda g: (g["kits_deduct"] + g["kits_hold"]), reverse=True)
    return out


@router.get("")
def list_suppliers():
    """One scorecard per supplier with real deliveries."""
    lines = _lines()
    by_supplier = {}
    for l in lines:
        by_supplier.setdefault(l["supplier_id"], []).append(l)
    cards = []
    for sid, ls in by_supplier.items():
        t = _totals(ls, None)
        cards.append({
            "supplier_id": sid,
            "supplier_name": ls[0]["supplier_name"],
            **t,
            **_grade(t["proof_of_delivery_pct"], t["confirmed_missing_pct"]),
        })
    return {
        "suppliers": cards,
        "grading": [{"grade": g, "meaning": m} for g, m, _ in GRADES],
        "excluded": "BS-kit deliveries only. Egg suppliers are scored on the Supplier Risk page.",
    }


@router.get("/{supplier_id}")
def supplier_statement(
    supplier_id: str,
    rate: Optional[float] = Query(default=None, gt=0, description="Contract rate in rupees per kit, to show amounts"),
):
    """Pay-on-proof statement for one supplier: what to release, hold and deduct."""
    lines = [l for l in _lines() if l["supplier_id"] == supplier_id]
    if not lines:
        raise HTTPException(status_code=404, detail=f"No real deliveries for supplier {supplier_id}")
    totals = _totals(lines, rate)

    data_quality = []
    if any(l["assignment_source"] == "unverified" for l in lines):
        data_quality.append("Driver and vehicle assignments come from rows marked 'unverified' in the supplier file.")
    same_name = query(
        "SELECT DISTINCT SupplierID FROM supplier_vehicle WHERE UPPER(REPLACE(SupplierName, 'Sree', 'Sri')) = UPPER(REPLACE(?, 'Sree', 'Sri')) AND SupplierID != ?",
        (lines[0]["supplier_name"], supplier_id),
    )
    if same_name:
        ids = ", ".join(r["SupplierID"] for r in same_name)
        data_quality.append(f"The same supplier name also appears under ID {ids} in the department supplier list. Confirm they are one supplier before paying.")

    over = sum(1 for l in lines if l["over_receipt"])
    if over:
        data_quality.append(f"{over} deliveries record more kits received than dispatched; only the dispatched quantity is counted for payment.")

    order = {"WITHHOLD": 0, "PART": 1, "HOLD": 2, "RELEASE": 3}
    lines.sort(key=lambda l: (order[l["decision"]], l["sector"] or "", l["awc_id"]))
    return {
        "supplier_id": supplier_id,
        "supplier_name": lines[0]["supplier_name"],
        "period": receipts.delivery_scope()["label"],
        "totals": totals,
        **_grade(totals["proof_of_delivery_pct"], totals["confirmed_missing_pct"]),
        "by_driver": _group(lines, "driver", ["vehicle"]),
        "by_sector": _group(lines, "sector", ["driver", "vehicle"]),
        "lines": lines,
        "data_quality": data_quality,
        "rule": "Suggested: release payment for the quantities each Anganwadi centre has confirmed receiving.",
    }
