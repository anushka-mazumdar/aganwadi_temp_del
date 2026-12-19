"""
routers/brief.py — Weekly action brief for each ICDS project (CDPO)
====================================================================
Officials will not log into a dashboard every day, so every week each CDPO
gets one short message (Telugu or English, WhatsApp-ready) listing the most
important things to do in their project, drawn from:

    1. Confirmed missing supplies, by children affected   (receipts + impact)
    2. Deliveries with no receipt confirmation            (receipts)
    3. Supplier payments on hold / to deduct              (pay_on_proof)
    4. Monsoon pre-positioning for hard-to-reach AWCs     (reachability)
    5. AWC locations to confirm                           (locations)

Telugu text is template-based and should be reviewed by a native speaker
before it is sent to officials.
"""

from datetime import date, datetime
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query

from db.engine import query
from routers import impact, locations, pay_on_proof, reachability, receipts

router = APIRouter()

MAX_ACTIONS = 10
MAX_MISSING_ACTIONS = 5  # AWCs named one by one; the rest are summed in one action
SEASON_TE = {"southwest_monsoon": "మే చివరికి", "northeast_monsoon": "సెప్టెంబర్ చివరికి"}


def _upcoming_season(today: date) -> str:
    return "northeast_monsoon" if 6 <= today.month <= 9 else "southwest_monsoon"


def _names(rows, key="awc_name", n=3):
    return ", ".join(str(r[key]).title() for r in rows[:n])


def _project_row(project: str):
    rows = query("SELECT district, COUNT(*) AS awcs FROM awc WHERE project = ? GROUP BY district ORDER BY awcs DESC", (project,))
    if not rows:
        raise HTTPException(status_code=404, detail=f"Unknown ICDS project: {project}")
    return rows[0]["district"], sum(r["awcs"] for r in rows)


def build_brief(project: str, today: date) -> dict:
    district, awcs = _project_row(project)
    actions = []

    # 1. Confirmed missing supplies (department records + AWW phone reports), one action per AWC
    per_awc = {}
    for m in impact.current_impact()["missing"]:
        if m["project"] != project:
            continue
        a = per_awc.setdefault(m["awc_id"], {**m, "kits_missing": 0, "kits_dispatched": 0, "months": []})
        a["kits_missing"] += m["kits_missing"]
        a["kits_dispatched"] += m["kits_dispatched"]
        a["children_not_covered"] = max(a["children_not_covered"] or 0, m["children_not_covered"] or 0) if m["children_not_covered"] is not None else None
        a["months"].append(receipts._month_label(m["batch"]))
    missing = sorted(per_awc.values(), key=lambda m: (m["children_not_covered"] or 0, m["kits_missing"]), reverse=True)
    for m in missing[:MAX_MISSING_ACTIONS]:
        months = ", ".join(sorted(set(m["months"]), key=m["months"].index))
        kids_en = f"; {m['children_not_covered']} children affected" if m["children_not_covered"] is not None else ""
        kids_te = f" {m['children_not_covered']} మంది పిల్లలు ప్రభావితం." if m["children_not_covered"] is not None else ""
        actions.append({
            "priority": 1, "type": "MISSING_SUPPLIES", "awc_id": m["awc_id"],
            "en": f"{m['awc_name'].title()} ({m['awc_id']}): {m['kits_missing']} of {m['kits_dispatched']} kits not received ({months}){kids_en}. Trace with the supplier.",
            "te": f"{m['awc_name'].title()} ({m['awc_id']}): {m['kits_dispatched']} కిట్లలో {m['kits_missing']} అందలేదు ({months}).{kids_te} సరఫరాదారుతో తనిఖీ చేయండి.",
            "weight": m["children_not_covered"] or m["kits_missing"],
        })
    if len(missing) > MAX_MISSING_ACTIONS:
        rest = missing[MAX_MISSING_ACTIONS:]
        actions.append({
            "priority": 1, "type": "MISSING_SUPPLIES", "awc_id": None, "awc_ids": [m["awc_id"] for m in rest],
            "en": f"{len(rest)} more AWCs have kits confirmed missing ({sum(m['kits_missing'] for m in rest)} kits). Full list on the Nutrition Impact page.",
            "te": f"మరో {len(rest)} కేంద్రాలకు కిట్లు అందలేదు ({sum(m['kits_missing'] for m in rest)} కిట్లు). పూర్తి జాబితా న్యూట్రిషన్ ఇంపాక్ట్ పేజీలో.",
            "weight": 0,
        })

    # 2. Deliveries waiting for the AWW to confirm, most children first (each AWC once)
    pending = [p for p in receipts.pending_receipts()["pending"] if p["project"] == project]
    children = {u["awc_id"]: u["children"] for u in impact.current_impact()["unconfirmed"] if u["children"] is not None}
    have_kids = bool(children)
    if pending:
        kits = sum(p["dispatched_qty"] for p in pending)
        as_of = datetime.combine(today, datetime.max.time())
        sent = [datetime.fromisoformat(p["dispatch_dt"][:19]) for p in pending if p.get("dispatch_dt")]
        days = max(0, (as_of - min(sent)).days) if sent else 0
        awcs_pending = {}
        for p in pending:
            awcs_pending.setdefault(p["awc_id"], p)
        kits_at = {}
        for p in pending:
            kits_at[p["awc_id"]] = kits_at.get(p["awc_id"], 0) + p["dispatched_qty"]
        ordered = sorted(awcs_pending.values(), key=lambda p: (children.get(p["awc_id"], 0), kits_at[p["awc_id"]]), reverse=True)
        kids = sum(children.get(a, 0) for a in awcs_pending)
        if have_kids:
            first = ", ".join(f"{p['awc_name'].title()} ({children.get(p['awc_id'], 0)} children)" for p in ordered[:3])
            first_te = ", ".join(f"{p['awc_name'].title()} ({children.get(p['awc_id'], 0)} మంది పిల్లలు)" for p in ordered[:3])
            who, who_te = f" ({kids} children)", f" ({kids} మంది పిల్లలు)"
        else:
            first = ", ".join(f"{p['awc_name'].title()} ({kits_at[p['awc_id']]} kits)" for p in ordered[:3])
            first_te = ", ".join(f"{p['awc_name'].title()} ({kits_at[p['awc_id']]} కిట్లు)" for p in ordered[:3])
            who = who_te = ""
        actions.append({
            "priority": 2, "type": "RECEIPT_NOT_CONFIRMED", "awc_id": None,
            "awc_ids": list(awcs_pending),
            "en": f"{len(awcs_pending)} AWCs{who} have not confirmed receipt of {kits} kits, sent up to {days} days before this brief. Call these AWWs first: {first}.",
            "te": f"{len(awcs_pending)} కేంద్రాలు{who_te} {kits} కిట్ల రసీదును నిర్ధారించలేదు ({days} రోజుల వరకు). ముందుగా ఈ కార్యకర్తలకు ఫోన్ చేయండి: {first_te}.",
            "weight": kids,
        })

    # 3. Supplier payments
    lines = [l for l in pay_on_proof._lines() if l["project"] == project]
    by_supplier = {}
    for l in lines:
        s = by_supplier.setdefault(l["supplier_name"], {"hold": 0, "deduct": 0})
        s["hold"] += l["kits_on_hold"]
        s["deduct"] += l["kits_missing"]
    payments = [{"supplier": k, **v} for k, v in by_supplier.items() if v["hold"] or v["deduct"]]

    # 4. Monsoon pre-positioning
    season = _upcoming_season(today)
    plan = reachability.preposition_plan(season=season, months=2, min_tier="HARD")
    pp = next((r for r in plan["by_project"] if r["project"] == project), None) if plan.get("available") else None
    if pp:
        actions.append({
            "priority": 3, "type": "PRE_POSITION", "awc_id": None,
            "en": f"Before the {plan['season']['label']}: place {pp['stock_tonnes']} t of stock for {pp['awcs']} hard-to-reach AWCs by {plan['season']['stock_by']} ({pp['at_awc']} at the AWC, {pp['at_hub']} via nearby safe AWCs, {pp['project_godown']} at the godown, {pp['verify_location']} need a GPS check first).",
            "te": f"వర్షాకాలానికి ముందు: కష్టంగా చేరే {pp['awcs']} కేంద్రాలకు {pp['stock_tonnes']} టన్నుల సరుకును {SEASON_TE[season]} నిల్వ చేయండి.",
            "weight": pp["children"],
        })

    # 5. Locations to confirm (hardest-to-reach first)
    loc = locations.queue(district=None, project=project, limit=50)
    if loc["count"]:
        top = loc["awcs"]
        actions.append({
            "priority": 4, "type": "LOCATION_CHECK", "awc_id": None,
            "en": f"{loc['count']} AWCs need their GPS location confirmed. Start with {_names(top)}.",
            "te": f"{loc['count']} కేంద్రాల జీపీఎస్ లొకేషన్ నిర్ధారించాలి. ముందుగా: {_names(top)}.",
            "weight": sum(a["children"] or 0 for a in top),
        })

    actions.sort(key=lambda a: (a["priority"], -a["weight"]))
    total_actions = len(actions)
    actions = actions[:MAX_ACTIONS]
    for i, a in enumerate(actions, 1):
        a["rank"] = i

    payment_en = [f"{p['supplier']}: suggested: hold payment for {p['hold']} kits until receipt is confirmed; deduct {p['deduct']} kits not received (as per contract)." for p in payments]
    payment_te = [f"{p['supplier']}: సూచన: రసీదు నిర్ధారణ వరకు {p['hold']} కిట్ల చెల్లింపు నిలిపి ఉంచవచ్చు; అందని {p['deduct']} కిట్లను ఒప్పందం ప్రకారం మినహాయించవచ్చు." for p in payments]

    week = today.strftime("%d %b %Y")
    text_en = "\n".join(
        [f"*{project.title()} ICDS project: weekly action brief* ({week})", f"{district} district · {awcs:,} AWCs", ""]
        + [f"{a['rank']}. {a['en']}" for a in actions]
        + ([""] + ["*Supplier payments*"] + payment_en if payment_en else [])
        + ([""] + [f"(+{total_actions - len(actions)} more items on the dashboard)"] if total_actions > len(actions) else [])
        + ["", "LastMile AI"]
    )
    text_te = "\n".join(
        [f"*{project.title()} ఐసీడీఎస్ ప్రాజెక్ట్: వారపు కార్యాచరణ నివేదిక* ({week})", f"{district} జిల్లా · {awcs:,} అంగన్‌వాడీ కేంద్రాలు", ""]
        + [f"{a['rank']}. {a['te']}" for a in actions]
        + ([""] + ["*సరఫరాదారు చెల్లింపులు*"] + payment_te if payment_te else [])
        + ([""] + [f"(డాష్‌బోర్డ్‌లో మరో {total_actions - len(actions)} అంశాలు ఉన్నాయి)"] if total_actions > len(actions) else [])
        + ["", "LastMile AI"]
    )
    return {
        "project": project, "district": district, "awcs": awcs, "week_of": today.isoformat(),
        "actions": actions, "total_actions": total_actions, "payments": payments,
        "text": {"en": text_en, "te": text_te},
        "whatsapp_url": {"en": f"https://wa.me/?text={quote(text_en)}", "te": f"https://wa.me/?text={quote(text_te)}"},
        "telugu_reviewed": False,
    }


@router.get("/projects")
def projects():
    """ICDS projects with how many action items each has, busiest first."""
    reach = reachability.available()
    hard = {}
    if reach:
        df = reachability._scored()
        hard = df[df["tier"] != "NORMAL"].groupby("project").size().to_dict()
    loc = {r["project"]: r["n"] for r in query(f"SELECT project, COUNT(*) AS n FROM awc WHERE {locations.NEEDS_CHECK} GROUP BY project")}
    fixed = locations.accepted_locations()
    if fixed:
        proj_of = {r["awc_id"]: r["project"] for r in query("SELECT awc_id, project FROM awc")}
        for awc_id in fixed:
            p = proj_of.get(awc_id)
            if p in loc:
                loc[p] = max(0, loc[p] - 1)
    surveyed = bool(query("SELECT 1 FROM awc WHERE electricity IS NOT NULL LIMIT 1"))
    power = {r["project"]: r["n"] for r in query("SELECT project, COUNT(*) AS n FROM awc WHERE electricity = 'NO' GROUP BY project")}
    pending, missing = {}, {}
    for p in receipts.pending_receipts()["pending"]:
        pending.setdefault(p["project"], set()).add(p["awc_id"])
    for m in impact.current_impact()["missing"]:
        missing.setdefault(m["project"], set()).add(m["awc_id"])

    out = []
    for r in query("SELECT project, district, COUNT(*) AS awcs FROM awc GROUP BY project ORDER BY project"):
        p = r["project"]
        out.append({
            "project": p, "district": r["district"], "awcs": r["awcs"],
            "missing_supplies": len(missing.get(p, ())), "receipts_pending": len(pending.get(p, ())),
            "hard_to_reach": int(hard.get(p, 0)) if reach else None, "locations_to_check": loc.get(p, 0),
            "no_electricity": power.get(p, 0) if surveyed else None,
        })
    out.sort(key=lambda x: (x["missing_supplies"], x["receipts_pending"], x["hard_to_reach"] or 0, x["locations_to_check"]), reverse=True)
    return {"projects": out}


@router.get("/{project}")
def project_brief(project: str, as_of: str = Query(None, description="YYYY-MM-DD, defaults to today")):
    try:
        today = date.fromisoformat(as_of) if as_of else date.today()
    except ValueError:
        raise HTTPException(status_code=400, detail="as_of must be YYYY-MM-DD")
    return build_brief(project, today)
