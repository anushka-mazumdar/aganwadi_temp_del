from fastapi import APIRouter, HTTPException

router = APIRouter()


from db.engine import query  # noqa: E402
from routers import planning_data as pdata, receipts  # noqa: E402

DATA_SOURCES = {
    "awc": "WD&CW AWC master",
    "bskit": "WD&CW BS Kit inventory log",
    "eggs": "WD&CW egg inventory log",
}


def _bskit_operations():
    # Department records with what Anganwadi Workers reported by phone applied.
    rows = receipts.bskit_rows_with_aww()
    aww_count = sum(1 for r in rows if r.get("confirmed_by"))
    dispatched = [r for r in rows if (r["DispatchQty"] or 0) > 0]
    delivered = [r for r in rows if r["delivery_status"] == "DELIVERED"]
    unconfirmed = [r for r in rows if r["delivery_status"] == "UNCONFIRMED"]
    anomalies = [r for r in rows if r["delivery_status"] in ("RECEIPT_ZERO_QTY", "SHORT_RECEIPT")]
    transit = [r["transit_duration_days"] for r in rows if r["transit_duration_days"] is not None]
    kits_dispatched = sum(r["DispatchQty"] or 0 for r in rows)
    kits_received = sum(r["ReceivedQty"] or 0 for r in rows)
    status_counts = {}
    for r in rows:
        status_counts[r["delivery_status"]] = status_counts.get(r["delivery_status"], 0) + 1
    return {
        "scope": receipts.delivery_scope(rows)["label"],
        # Rows are one per AWC and month: AWC counts are distinct centres, the % is per delivery.
        "awcs": len({r["AWCID"] for r in rows}),
        "awcs_dispatched": len({r["AWCID"] for r in dispatched}),
        "awcs_receipt_confirmed": len({r["AWCID"] for r in delivered}),
        "deliveries": len(dispatched),
        "receipt_confirmed_pct": round(len(delivered) / len(dispatched) * 100, 1) if dispatched else None,
        "awcs_unconfirmed": len({r["AWCID"] for r in unconfirmed}),
        "awcs_with_anomaly": len({r["AWCID"] for r in anomalies}),
        "kits_dispatched": int(kits_dispatched),
        "kits_receipt_confirmed": int(kits_received),
        "avg_transit_days": round(sum(transit) / len(transit), 1) if transit else None,
        "status_counts": status_counts,
        "confirmed_by_aww_phone": aww_count,
        "_unconfirmed": unconfirmed,
        "_anomalies": anomalies,
    }


def _pct(part, whole):
    return round(float(part) / float(whole) * 100, 1) if whole else None


def _district_rows():
    """Per district, from the department's AWC master and inventory logs (latest month)."""
    awcs = {r["district"]: r["n"] for r in query("SELECT District AS district, COUNT(*) AS n FROM awc_master GROUP BY District")}
    nogps = {r["district"]: r["n"] for r in query(
        "SELECT district, COUNT(*) AS n FROM awc WHERE geo_confidence IN ('low', 'missing') GROUP BY district")}
    d, ms = pdata.monthly(), pdata.months()
    last = d[d["month"] == ms[-1]] if ms else d.iloc[0:0]
    g = last.groupby(["District", "commodity"])[["indent", "dispatched", "received", "unconfirmed"]].sum()
    rows = []
    for dist, n in awcs.items():
        r = {"district": dist, "awcs": int(n), "awcs_location_to_check": int(nogps.get(dist, 0))}
        for c, key in (("Eggs", "eggs"), ("BS Kit", "bskit")):
            v = g.loc[(dist, c)] if (dist, c) in g.index else None
            r[f"{key}_indent"] = None if v is None else int(v["indent"])
            r[f"{key}_received"] = None if v is None else int(v["received"])
            r[f"{key}_received_pct"] = None if v is None else _pct(v["received"], v["indent"])
            r[f"{key}_unconfirmed"] = None if v is None else int(v["unconfirmed"])
        rows.append(r)
    rows.sort(key=lambda r: (r["eggs_received_pct"] if r["eggs_received_pct"] is not None else 101))
    return rows, (pdata.month_label(ms[-1]) if ms else None)


def _latest_totals():
    d, ms = pdata.monthly(), pdata.months()
    if not ms:
        return {}
    last = d[d["month"] == ms[-1]].groupby("commodity")[["indent", "received"]].sum()
    return {c: _pct(last.loc[c, "received"], last.loc[c, "indent"]) for c in last.index}


@router.get("/real-operations")
def real_operations():
    """Operations overview built only from real and published data."""
    try:
        bskit = _bskit_operations()
        districts, month = _district_rows()
        latest = _latest_totals()

        alerts = []
        # Worker phone reports first (new and actionable), then the largest shortfalls.
        worst = sorted(bskit["_anomalies"], key=lambda r: (bool(r.get("confirmed_by")), int(r["DispatchQty"] or 0) - int(r["ReceivedQty"] or 0)), reverse=True)
        if worst:
            short = sum(int(r["DispatchQty"] or 0) - int(r["ReceivedQty"] or 0) for r in worst)
            alerts.append({
                "type": "RECEIPT_ANOMALY", "severity": "Critical", "district": "All districts",
                "message": f"{bskit['awcs_with_anomaly']:,} AWCs confirmed receiving fewer BS kits than dispatched ({short:,} kits short in {len(worst):,} deliveries). Largest shortfalls below.",
                "source": DATA_SOURCES["bskit"],
            })
        for r in worst[:15]:
            alerts.append({
                "type": "RECEIPT_ANOMALY", "severity": "Critical", "district": r["District"],
                "message": f"{r['AWCName']} AWC ({r['AWCID']}, {r['Sector']}): {int(r['ReceivedQty'] or 0)} of {int(r['DispatchQty'])} BS Kits confirmed received",
                "source": r.get("confirmed_by") or DATA_SOURCES["bskit"],
            })
        if bskit["_unconfirmed"]:
            kits = sum(int(r["DispatchQty"] or 0) for r in bskit["_unconfirmed"])
            scope = receipts.delivery_scope(bskit["_unconfirmed"])
            since = scope["first_dispatch"] or "dispatch"
            n_districts = len(scope["districts"])
            alerts.append({
                "type": "RECEIPT_NOT_CONFIRMED", "severity": "High",
                "district": ", ".join(scope["districts"]) if n_districts <= 3 else f"{n_districts} districts",
                "message": f"{bskit['awcs_unconfirmed']:,} AWCs have no receipt confirmation for {kits} items ({', '.join(scope['items'])}) dispatched since {since}",
                "source": DATA_SOURCES["bskit"],
            })
        for d in districts[:3]:
            if d["eggs_received_pct"] is not None and d["eggs_received_pct"] < 95:
                alerts.append({
                    "type": "EGG_SHORTFALL", "severity": "Medium", "district": d["district"],
                    "message": f"{d['district']}: {d['eggs_received_pct']}% of the egg indent confirmed received in {month} "
                               f"({d['eggs_received']:,} of {d['eggs_indent']:,} eggs)",
                    "source": DATA_SOURCES["eggs"],
                })

        return {
            "kpis": {
                "bskit_receipt_confirmed_pct": bskit["receipt_confirmed_pct"],
                "bskit_awcs_unconfirmed": bskit["awcs_unconfirmed"],
                "bskit_awcs_with_anomaly": bskit["awcs_with_anomaly"],
                "bskit_avg_transit_days": bskit["avg_transit_days"],
                "eggs_received_pct": latest.get("Eggs"),
                "bskit_received_pct": latest.get("BS Kit"),
                "latest_month": month,
                "awcs": sum(d["awcs"] for d in districts),
                "awcs_location_to_check": sum(d["awcs_location_to_check"] for d in districts),
            },
            "bskit": {k: v for k, v in bskit.items() if not k.startswith("_")},
            "delivery_scope": receipts.delivery_scope(),
            "alerts": alerts,
            "districts": districts,
            "not_available": [
                {"item": "Grievances", "reason": "No grievance records from the department yet."},
                {"item": "Beneficiary counts and AWC infrastructure", "reason": "Not in the department's AWC master yet."},
                {"item": "Milk and Balamrutham supply", "reason": "Only egg and BS Kit logs have been shared."},
                {"item": "Warehouse stock levels", "reason": "No stock or warehouse inventory data yet."},
                {"item": "Statewide delivery tracking", "reason": f"Real delivery records currently cover: {receipts.delivery_scope()['label']}."},
            ],
            "sources": DATA_SOURCES,
        }
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Real operations data unavailable: {e}")
