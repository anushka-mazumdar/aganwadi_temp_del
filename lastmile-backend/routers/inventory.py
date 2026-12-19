"""
routers/inventory.py — Supply position from the department's inventory logs
==========================================================================
What was indented, dispatched and confirmed received, for eggs and BS kits, month
by month, at any level (state -> district -> project -> sector -> AWC), and the
dispatches still waiting for the AWC to confirm receipt. Built on
routers/planning_data.py. There is no warehouse or AWC stock-on-hand in the
department's data, so none is shown.
"""

from fastapi import APIRouter, Query

from routers import planning_data as pdata

router = APIRouter()

CHILD = [("District", "District", None), ("ProjectName", "Project", None),
         ("SectorID", "Sector", "Sector"), ("AWCID", "AWC", "AWCName")]
COLS = ["indent", "dispatched", "received", "unconfirmed"]


def _child(district, project, sector_id):
    return CHILD[3] if sector_id else CHILD[2] if project else CHILD[1] if district else CHILD[0]


def _row(x) -> dict:
    indent, received = float(x["indent"]), float(x["received"])
    return {"indent": round(indent), "dispatched": round(float(x["dispatched"])), "received": round(received),
            "gap": round(max(0.0, indent - received)), "unconfirmed": int(x["unconfirmed"]),
            "fulfilment_pct": round(100 * received / indent, 1) if indent else None}


@router.get("/position")
def supply_position(district: str | None = Query(None), project: str | None = Query(None),
                    sector_id: str | None = Query(None), commodity: str | None = Query(None),
                    month: str | None = Query(None, description="e.g. 'Oct 2025'; default the latest")):
    """Monthly totals for the area, and the breakdown one level down for one month."""
    d = pdata.filtered(district, project, sector_id, commodity)
    ms = pdata.months()
    if d.empty or not ms:
        return {"months": [], "trend": [], "breakdown": [], "level": None, "awcs": 0}
    labels = {pdata.month_label(m): m for m in ms}
    pick = labels.get(month, ms[-1])
    trend = [{"month": pdata.month_label(m), "commodity": c, "unit": pdata.UNITS[c], **_row(x)}
             for (m, c), x in d.groupby(["month", "commodity"])[COLS].sum().iterrows()]
    by, label, name_col = _child(district, project, sector_id)
    sel = d[d["month"] == pick]
    names = sel.groupby(by)[name_col].first() if name_col else None
    breakdown = [{"id": uid, "name": names[uid] if names is not None else uid, "commodity": c,
                  "unit": pdata.UNITS[c], **_row(x)}
                 for (uid, c), x in sel.groupby([by, "commodity"])[COLS].sum().iterrows()]
    breakdown.sort(key=lambda r: (r["fulfilment_pct"] if r["fulfilment_pct"] is not None else 101, -r["gap"]))
    return {"months": list(labels), "month": pdata.month_label(pick), "level": label,
            "awcs": int(d["AWCID"].nunique()), "trend": trend, "breakdown": breakdown}


@router.get("/unconfirmed")
def unconfirmed(district: str | None = Query(None), project: str | None = Query(None),
                sector_id: str | None = Query(None), commodity: str | None = Query(None),
                month: str | None = Query(None), limit: int = Query(200, ge=1, le=2000)):
    """Dispatches with no receipt at the AWC, largest first."""
    d = pdata.filtered(district, project, sector_id, commodity)
    if d.empty:
        return {"rows": [], "total": 0}
    d = d[d["unconfirmed"] == 1]
    if month:
        d = d[d["month"].map(pdata.month_label) == month]
    d = d.sort_values(["dispatched", "month"], ascending=[False, False])
    rows = [{"awc_id": r.AWCID, "awc_name": r.AWCName, "sector": r.Sector, "project": r.ProjectName,
             "district": r.District, "commodity": r.commodity, "line": r.line, "unit": pdata.UNITS[r.commodity],
             "month": pdata.month_label(r.month), "dispatched": round(float(r.dispatched)), "supplier": r.SupplierName}
            for r in d.head(limit).itertuples()]
    return {"rows": rows, "total": len(d)}
