"""
routers/impact.py — Nutrition Impact ("meals missed")
======================================================
Turns supply shortfalls into the people they affect, so officials can rank
problems by children and mothers affected instead of by kilograms.

Two views:

  /api/impact/current     BS Kit deliveries (department records + AWW phone
                          responses): AWCs with kits missing or unconfirmed.
                          Children and women affected are added once the
                          department shares beneficiary counts per AWC (the
                          AWC master does not hold them); until then they are null.

  /api/impact/historical  CAG audit shortfalls (2019-22) converted into
                          beneficiary-days / child-months using the ration
                          norms below. Not active: answers "no data yet" until
                          the CAG files are loaded (routers/public_data.py).

The norms are assumptions for the POC. They are listed in one place, returned
by /api/impact/norms and shown in the UI, and must be checked against the
current AP WD&CW Government Order before the figures are quoted officially.
"""

from fastapi import APIRouter, HTTPException

from routers import public_data, receipts

router = APIRouter()

NORMS = {
    "feeding_days_per_month": {
        "value": 25, "unit": "days / month",
        "basis": "ICDS Supplementary Nutrition norm of 300 feeding days a year.",
    },
    "milk_ml_per_beneficiary_day": {
        "value": 200, "unit": "ml / beneficiary / day",
        "basis": "Assumed daily milk ration for pregnant and lactating women. Verify against the current AP GO.",
    },
    "balamrutham_kg_per_child_month": {
        "value": 2.5, "unit": "kg / child / month",
        "basis": "Assumed Balamrutham take-home ration for children 7 months to 3 years. Verify against the current AP GO.",
    },
    "eggs_per_beneficiary_month": {
        "value": 25, "unit": "eggs / beneficiary / month",
        "basis": "Assumed one egg per feeding day. Verify against the current AP GO.",
    },
}
AUDIT_MONTHS = 36  # Apr 2019 - Mar 2022


def _n(v):
    return int(v or 0)


NO_BENEFICIARIES = "No department data yet: beneficiary counts per AWC have not been shared, so children and women affected are not shown."


def _people(r):
    """(children, women, all beneficiaries) at the AWC, or Nones where the data has no counts."""
    keys = ("child_6m_3_count", "child_3y_6_count", "pw_count", "lm_count", "total_beneficiaries")
    if all(r.get(k) is None for k in keys):
        return None, None, None
    children = _n(r.get("child_6m_3_count")) + _n(r.get("child_3y_6_count"))
    women = _n(r.get("pw_count")) + _n(r.get("lm_count"))
    total = _n(r.get("total_beneficiaries"))
    return children, women, max(total, children + women)


def _share(n, share):
    return None if n is None else round(n * share)


def _sum(values):
    values = [v for v in values if v is not None]
    return sum(values) if values else None


@router.get("/norms")
def norms():
    return {"norms": NORMS, "verified": False,
            "note": "POC assumptions. Confirm with the current AP WD&CW Government Order before official use."}


@router.get("/current")
def current_impact():
    """
    AWCs in the BS Kit pilot where supplies are missing (confirmed short or
    nothing received) or unconfirmed, with the beneficiaries they serve.
    """
    try:
        rows = receipts.bskit_rows_with_aww()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Delivery data unavailable: {e}")

    missing, at_risk = [], []
    for r in rows:
        sent = _n(r["DispatchQty"])
        if sent == 0:
            continue
        children, women, total = _people(r)
        status = r["delivery_status"]
        base = {
            "awc_id": r["AWCID"], "item": r.get("ItemType"), "batch": r.get("MonthYear"),
            "month": receipts._month_label(r.get("MonthYear")),
            "awc_name": r["AWCName"], "sector": r["Sector"],
            "project": r["ProjectName"], "district": r["District"],
            "children": children, "women": women, "beneficiaries": total,
            "kits_dispatched": sent, "status": status,
            "reported_by": r.get("confirmed_by") or "Department record",
        }
        if status in ("RECEIPT_ZERO_QTY", "SHORT_RECEIPT"):
            received = _n(r["ReceivedQty"])
            share = (sent - received) / sent
            missing.append({
                **base,
                "kits_received": received,
                "kits_missing": sent - received,
                "missing_pct": round(share * 100, 1),
                # Beneficiaries left without their share, assuming kits cover beneficiaries evenly
                "beneficiaries_not_covered": _share(total, share),
                "children_not_covered": _share(children, share),
            })
        elif status == "UNCONFIRMED":
            at_risk.append(base)

    rank = lambda x: (x["children_not_covered"] or 0, x["beneficiaries_not_covered"] or 0, x["kits_missing"])  # noqa: E731
    missing.sort(key=rank, reverse=True)
    at_risk.sort(key=lambda x: (x["children"] or 0, x["kits_dispatched"]), reverse=True)
    have_counts = any(m["beneficiaries"] is not None for m in missing + at_risk)

    # Rows are per AWC and month; the summary counts each AWC once (its worst month).
    worst_missing = {}
    for m in missing:
        w = worst_missing.get(m["awc_id"])
        if w is None or rank(m) > rank(w):
            worst_missing[m["awc_id"]] = m
    unconfirmed_awcs = {a["awc_id"]: a for a in at_risk}

    return {
        "scope": receipts.delivery_scope(rows)["label"],
        "summary": {
            "awcs_with_missing_supplies": len(worst_missing),
            "deliveries_with_missing_supplies": len(missing),
            "kits_missing": sum(m["kits_missing"] for m in missing),
            "beneficiaries_not_covered": _sum(m["beneficiaries_not_covered"] for m in worst_missing.values()),
            "children_not_covered": _sum(m["children_not_covered"] for m in worst_missing.values()),
            "awcs_unconfirmed": len(unconfirmed_awcs),
            "deliveries_unconfirmed": len(at_risk),
            "kits_unconfirmed": sum(a["kits_dispatched"] for a in at_risk),
            "children_at_unconfirmed_awcs": _sum(a["children"] for a in unconfirmed_awcs.values()),
            "women_at_unconfirmed_awcs": _sum(a["women"] for a in unconfirmed_awcs.values()),
            "beneficiaries_at_unconfirmed_awcs": _sum(a["beneficiaries"] for a in unconfirmed_awcs.values()),
        },
        "beneficiaries_available": have_counts,
        "beneficiaries_note": None if have_counts else NO_BENEFICIARIES,
        "missing": missing,
        "unconfirmed": at_risk,
        "method": ("Beneficiaries not covered = beneficiaries at the AWC x share of kits missing." if have_counts else
                   "Kits missing = dispatched minus confirmed received, per delivery (department BS Kit log and AWW phone reports)."),
    }


@router.get("/historical")
def historical_impact():
    """CAG audit shortfalls converted into people and time without their ration."""
    if not public_data.available("milk"):
        return {"available": False, "reason": public_data.NO_DATA, "summary": {}, "milk_by_project": [],
                "balamrutham_by_month": [], "eggs_by_district": [], "norms": NORMS, "norms_verified": False}
    days = NORMS["feeding_days_per_month"]["value"]
    milk_l_day = NORMS["milk_ml_per_beneficiary_day"]["value"] / 1000
    bal_kg = NORMS["balamrutham_kg_per_child_month"]["value"]
    eggs_month = NORMS["eggs_per_beneficiary_month"]["value"]

    projects = []
    for p in public_data.cag_milk_by_project()["projects"]:
        beneficiary_days = p["short_litres"] / milk_l_day
        projects.append({
            "icds_project": p["icds_project"],
            "district_2025": p["district_2025"],
            "short_supply_pct": p["short_supply_pct"],
            "milk_beneficiary_days_missed": round(beneficiary_days),
            # People who would have gone without milk for the whole audit period
            "full_period_equivalent_beneficiaries": round(beneficiary_days / (days * AUDIT_MONTHS)),
            # Average number of people at each AWC who went without milk in a typical month
            "people_without_milk_per_awc_month": round(beneficiary_days / AUDIT_MONTHS / p["awcs_in_audit"] / days),
        })
    projects.sort(key=lambda x: x["milk_beneficiary_days_missed"], reverse=True)

    bal = public_data.cag_balamrutham_monthly()
    bal_months = []
    for m in bal["months"]:
        if m["status"] != "ok":
            continue
        short_kg = (m["indent_mt"] - m["received_mt"]) * 1000
        bal_months.append({
            "month": m["month"],
            "short_pct": m["short_pct"],
            "child_months_missed": max(0, round(short_kg / bal_kg)),
        })

    eggs = []
    for d in public_data.cag_eggs_by_district()["districts"]:
        eggs.append({
            "district_as_reported": d["district_as_reported"],
            "short_supply_pct": d["short_supply_pct"],
            "beneficiary_months_missed": round(d["short_qty"] / eggs_month),
            "months_covered": d["months_covered"],
        })

    worst = max(bal_months, key=lambda m: m["child_months_missed"]) if bal_months else None
    return {
        "available": True,
        "summary": {
            "milk_beneficiary_days_missed": sum(p["milk_beneficiary_days_missed"] for p in projects),
            "balamrutham_child_months_missed": sum(m["child_months_missed"] for m in bal_months),
            "worst_balamrutham_month": worst,
            "egg_beneficiary_months_missed": sum(e["beneficiary_months_missed"] for e in eggs),
        },
        "milk_by_project": projects,
        "balamrutham_by_month": bal_months,
        "eggs_by_district": eggs,
        "norms": NORMS,
        "norms_verified": False,
        "source": {**public_data.CAG_SOURCE},
    }
