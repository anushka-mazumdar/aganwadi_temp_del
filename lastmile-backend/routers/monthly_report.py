"""
routers/monthly_report.py — One-tap monthly report for an Anganwadi centre
===========================================================================
Turns what the AWW already records in the app (confirmed deliveries, stock
received, daily use, problems) into the monthly report she prepares for her
supervisor, so she does not copy registers by hand:

  * centre details and beneficiaries
  * stock register per item: opening, received (department / other),
    used, expired, closing, days of stock left
  * feeding days and beneficiaries served
  * deliveries dispatched that month and what was confirmed
  * problems reported and their status
  * suggested indent for next month

Available as JSON, as WhatsApp-ready text (Telugu / English) and as CSV.
The layout covers the stock, distribution and problem sections of the usual
supervisor report; it should be matched to the department's exact format.
"""

import calendar
import csv
import io
from datetime import date, datetime
from typing import Optional
from urllib.parse import quote

import pandas as pd
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from routers import field_app, receipts

router = APIRouter()

TE_ITEM = {"BS KIT": "BS కిట్", "BALAMRUTHAM": "బాలామృతం", "EGGS": "గుడ్లు", "MILK": "పాలు",
           "RICE": "బియ్యం", "DAL": "పప్పు", "OIL": "నూనె"}
TE_UNIT = {"kits": "కిట్లు", "kg": "కిలో", "eggs": "గుడ్లు", "litres": "లీటర్లు", "units": ""}
TE_STATUS = {"OPEN": "తెరిచి ఉంది", "RESOLVED": "పరిష్కరించబడింది"}
TE_DELIVERY = {"DELIVERED": "పూర్తిగా అందింది", "SHORT_RECEIPT": "తక్కువ అందింది",
               "RECEIPT_ZERO_QTY": "అందలేదు", "UNCONFIRMED": "నిర్ధారణ లేదు"}
EN_DELIVERY = {"DELIVERED": "received in full", "SHORT_RECEIPT": "received short",
               "RECEIPT_ZERO_QTY": "not received", "UNCONFIRMED": "not confirmed"}


def _month_bounds(month: Optional[str]):
    today = datetime.now(field_app.IST).date()
    if month:
        try:
            y, m = (int(x) for x in month.split("-"))
            start = date(y, m, 1)
        except (ValueError, TypeError):
            raise HTTPException(status_code=400, detail="month must be YYYY-MM")
    else:
        start = today.replace(day=1)
    if start > today:
        raise HTTPException(status_code=400, detail="That month has not started yet")
    end = date(start.year, start.month, calendar.monthrange(start.year, start.month)[1])
    return start, end, today


def _en_item(it: str) -> str:
    return "BS kit" if it == "BS KIT" else it.capitalize()


def _dash(v):
    return "—" if v is None else v


def _n(v):
    v = round(float(v or 0), 1)
    return int(v) if v == int(v) else v


def build_report(awc_id: str, month: Optional[str] = None) -> dict:
    start, end, today = _month_bounds(month)
    s0, s1 = start.isoformat(), end.isoformat()
    awc = field_app._awc(awc_id)
    aid = awc["awc_id"]
    as_of = min(end, today)

    items = {}

    def item(name):
        it = field_app._item(name)
        return items.setdefault(it, {"item": it, "unit": field_app.ITEM_UNITS.get(it, "units"), "opening": 0.0,
                                     "received_department": 0.0, "received_other": 0.0, "used": 0.0,
                                     "feeding_days": set()})

    deliveries, delivery_months = [], set()
    for r in receipts.bskit_rows_with_aww():
        if r["AWCID"] != aid:
            continue
        sent_on = (r.get("dispatch_dt") or "")[:10]
        if sent_on:
            delivery_months.add(sent_on[:7])
        got_on = (r.get("receipt_dt") or "")[:10]
        qty = float(r["ReceivedQty"] or 0) if r["delivery_status"] in ("DELIVERED", "SHORT_RECEIPT", "RECEIPT_ZERO_QTY") else 0.0
        if qty and got_on:
            e = item(r["ItemType"])
            if got_on < s0:
                e["opening"] += qty
            elif got_on <= s1:
                e["received_department"] += qty
        if sent_on and s0 <= sent_on <= s1 and float(r["DispatchQty"] or 0) > 0:
            deliveries.append({
                "item": field_app._item(r["ItemType"]), "dispatched": _n(r["DispatchQty"]),
                "received": _n(r["ReceivedQty"]) if r["delivery_status"] != "UNCONFIRMED" else None,
                "status": r["delivery_status"], "supplier": r.get("SupplierName"),
                "proof": r.get("confirmed_by") or ("Department receipt" if r["delivery_status"] != "UNCONFIRMED" else None),
                "dispatched_on": sent_on,
            })

    # Eggs: the department's egg log, through the supply engine (several part-deliveries a month).
    try:
        from routers import supply_chain
        st = supply_chain.state()
        eggs = st["df"] if not st.get("empty") else None
    except Exception:
        eggs = None
    if eggs is not None and len(eggs):
        eggs = eggs[(eggs["awc_id"].astype(str) == str(aid)) & (eggs["commodity"] == "Eggs")]
        for r in eggs.to_dict("records"):
            sent_on = r["dispatch_time"].strftime("%Y-%m-%d") if pd.notna(r["dispatch_time"]) else ""
            got_on = r["awc_received_time"].strftime("%Y-%m-%d") if pd.notna(r["awc_received_time"]) else ""
            sent, got = float(r["quantity"] or 0), r["received_qty"]
            if sent_on:
                delivery_months.add(sent_on[:7])
            # Eggs are perishable and no usage is recorded, so earlier months are not carried as opening stock.
            if got_on and pd.notna(got) and got and s0 <= got_on <= s1:
                item("Eggs")["received_department"] += float(got)
            if sent_on and s0 <= sent_on <= s1 and sent > 0:
                status = ("UNCONFIRMED" if not got_on or pd.isna(got) else "RECEIPT_ZERO_QTY" if float(got) == 0
                          else "SHORT_RECEIPT" if float(got) < sent else "DELIVERED")
                deliveries.append({
                    "item": "EGGS", "dispatched": _n(sent), "received": None if status == "UNCONFIRMED" else _n(got),
                    "status": status, "supplier": r.get("source_name") or None,
                    "proof": None if status == "UNCONFIRMED" else "Department receipt", "dispatched_on": sent_on,
                })
        deliveries.sort(key=lambda d: (d["dispatched_on"], d["item"]))

    beneficiaries_by_day = {}
    with field_app._conn() as conn:
        for r in conn.execute("SELECT item, qty, entry_date FROM stock_in WHERE awc_id = ? AND entry_date <= ?", (aid, s1)):
            e = item(r["item"])
            if r["entry_date"] < s0:
                e["opening"] += r["qty"]
            else:
                e["received_other"] += r["qty"]
        for r in conn.execute("SELECT item, qty, entry_date, beneficiaries_served FROM usage_log WHERE awc_id = ? AND entry_date <= ?", (aid, s1)):
            e = item(r["item"])
            if r["entry_date"] < s0:
                e["opening"] -= r["qty"]
            else:
                e["used"] += r["qty"]
                e["feeding_days"].add(r["entry_date"])
                if r["beneficiaries_served"] is not None:
                    beneficiaries_by_day[r["entry_date"]] = max(beneficiaries_by_day.get(r["entry_date"], 0), r["beneficiaries_served"])
        issues = [dict(r) for r in conn.execute(
            "SELECT category, item, note, status, created_at, resolution FROM issues WHERE awc_id = ? AND substr(created_at, 1, 10) BETWEEN ? AND ? ORDER BY id",
            (aid, s0, s1))]

    current = {s["item"]: s for s in field_app.stock_with_expiry(aid)["stock"]} if end >= today else {}
    expired = {}
    for a in field_app.expiry_batches(aid, as_of)["alerts"]:
        if a["status"] == "EXPIRED" and a["expiry_date"] and a["expiry_date"] <= s1:
            expired[a["item"]] = expired.get(a["item"], 0) + a["at_risk_qty"]

    stock = []
    all_days = set()
    for it, e in sorted(items.items()):
        received = e["received_department"] + e["received_other"]
        closing = e["opening"] + received - e["used"]
        exp = expired.get(it, 0)
        usable = closing - exp
        days = len(e["feeding_days"])
        all_days |= e["feeding_days"]
        daily = (e["used"] / days) if days else (current.get(it, {}).get("daily_use") or 0)
        indent = current.get(it, {}).get("suggested_indent") if it in current else (
            max(0, round(daily * field_app.FEEDING_DAYS - max(usable, 0))) if daily else None)
        no_balance = it == "EGGS" and not e["used"]  # perishable, no usage recorded: a running balance would mislead
        stock.append({
            "item": it, "unit": e["unit"], "opening": None if no_balance else _n(e["opening"]),
            "received_department": _n(e["received_department"]), "received_other": _n(e["received_other"]),
            "used": _n(e["used"]), "expired": _n(exp), "closing": None if no_balance else _n(closing), "usable_closing": None if no_balance else _n(usable),
            "days_of_stock": round(max(usable, 0) / daily, 1) if daily else None,
            "feeding_days": days, "suggested_indent": indent,
            "note": ("More used than recorded as received; check entries" if closing < 0 else
                     "No balance shown: eggs are perishable and no usage is recorded" if no_balance else None),
        })

    served = list(beneficiaries_by_day.values())
    issue_counts = {}
    for i in issues:
        k = field_app.ISSUE_CATEGORIES.get(i["category"], (i["category"],))[0]
        issue_counts[k] = issue_counts.get(k, 0) + 1

    report = {
        "awc": {"awc_id": aid, "awc_name": awc["awc_name"], "project": awc["project"], "sector": awc["sector"],
                "district": awc["district"],
                "pregnant_women": _int(awc["pw_count"]), "lactating_mothers": _int(awc["lm_count"]),
                "children_6m_3y": _int(awc["child_6m_3_count"]), "children_3y_6y": _int(awc["child_3y_6_count"])},
        "month": start.strftime("%Y-%m"), "month_label": start.strftime("%B %Y"),
        "period": {"from": s0, "to": s1, "as_of": as_of.isoformat(), "complete": end < today},
        "stock": stock,
        "feeding_days": len(all_days),
        "beneficiaries_served": {"days_recorded": len(served),
                                 "average_per_day": round(sum(served) / len(served)) if served else None,
                                 "highest_day": max(served) if served else None},
        "deliveries": deliveries,
        "delivery_months": sorted(delivery_months, reverse=True),  # months with a dispatch to this AWC, for the month picker
        "issues": issues,
        "issue_counts": issue_counts,
        "issues_open": sum(1 for i in issues if i["status"] == "OPEN"),
        "generated_at": datetime.now(field_app.IST).isoformat(timespec="seconds"),
    }
    from routers import thr
    t = thr.summary_for(aid, s0)
    report["thr"] = {k: t[k] for k in ("given", "families_asked", "confirmed", "disputed", "awaiting", "confirmed_pct")}
    from routers import growth
    g = growth.summary_for(aid, s0)
    report["growth"] = {"children": g["children"], "measured_this_month": g["measured_this_month"],
                        "sam": g["with_flag"]["SAM"], "mam": g["with_flag"]["MAM"],
                        "underweight": g["with_flag"]["UNDERWEIGHT"] + g["with_flag"]["SEVERELY_UNDERWEIGHT"],
                        "stunted": g["with_flag"]["STUNTED"] + g["with_flag"]["SEVERELY_STUNTED"],
                        "faltering": g["with_flag"]["FALTERING"]}
    report["text"] = {"en": _text_en(report), "te": _text_te(report)}
    report["whatsapp_url"] = {k: f"https://wa.me/?text={quote(v)}" for k, v in report["text"].items()}
    return report


def _int(v):
    return None if v is None else int(v)


def _has_counts(a):
    return a["children_6m_3y"] is not None or a["pregnant_women"] is not None


def _text_en(r):
    a = r["awc"]
    lines = [f"*Monthly report: {a['awc_name']} AWC ({a['awc_id']})*", f"{r['month_label']} · {a['project']} project · {a['sector']} sector"]
    if _has_counts(a):
        lines.append(f"Beneficiaries: {(a['children_6m_3y'] or 0) + (a['children_3y_6y'] or 0)} children, {a['pregnant_women'] or 0} pregnant, {a['lactating_mothers'] or 0} lactating")
    lines.append("")
    lines.append(f"*Feeding days recorded:* {r['feeding_days']}")
    b = r["beneficiaries_served"]
    if b["average_per_day"] is not None:
        lines.append(f"*Beneficiaries served:* {b['average_per_day']} a day on average (highest {b['highest_day']})")
    lines += ["", "*Stock register*"]
    for s in r["stock"]:
        u = s["unit"]
        rec = s["received_department"] + s["received_other"]
        line = f"- {_en_item(s['item'])}: opening {_dash(s['opening'])}, received {_n(rec)}, used {s['used']}"
        if s["expired"]:
            line += f", expired {s['expired']}"
        line += f", closing {_dash(s['closing'])} {u}"
        if s["days_of_stock"] is not None:
            line += f" ({s['days_of_stock']} days left)"
        lines.append(line)
    if r["deliveries"]:
        lines += ["", "*Deliveries this month*"]
        for d in r["deliveries"]:
            got = "" if d["received"] is None else f", received {d['received']}"
            lines.append(f"- {_en_item(d['item'])}: {d['dispatched']} sent{got} ({EN_DELIVERY.get(d['status'], d['status'])})")
    if r.get("thr", {}).get("given"):
        t = r["thr"]
        lines += ["", f"*Take-home ration:* given {t['given']} times; families confirmed {t['confirmed']}, disputed {t['disputed']}, awaiting {t['awaiting']}"]
    g = r.get("growth") or {}
    if g.get("children"):
        lines += ["", f"*Growth monitoring:* {g['measured_this_month']} of {g['children']} children weighed this month; "
                      f"SAM {g['sam']}, MAM {g['mam']}, underweight {g['underweight']}, stunted {g['stunted']}, not gaining weight {g['faltering']}"]
    lines += ["", f"*Problems reported:* {len(r['issues'])} ({r['issues_open']} open)"]
    for k, v in r["issue_counts"].items():
        lines.append(f"- {k}: {v}")
    indents = [s for s in r["stock"] if s["suggested_indent"]]
    if indents:
        lines += ["", "*Suggested indent for next month*"]
        lines += [f"- {_en_item(s['item'])}: {s['suggested_indent']} {s['unit']}" for s in indents]
    lines += ["", "LastMile AI"]
    return "\n".join(lines)


def _text_te(r):
    a = r["awc"]
    it = lambda x: TE_ITEM.get(x, x.title())
    un = lambda x: TE_UNIT.get(x, x)
    lines = [f"*నెలవారీ నివేదిక: {a['awc_name']} అంగన్‌వాడీ కేంద్రం ({a['awc_id']})*", f"{r['month_label']} · {a['project']} ప్రాజెక్ట్ · {a['sector']} సెక్టార్"]
    if _has_counts(a):
        lines.append(f"లబ్ధిదారులు: {(a['children_6m_3y'] or 0) + (a['children_3y_6y'] or 0)} మంది పిల్లలు, {a['pregnant_women'] or 0} గర్భిణీలు, {a['lactating_mothers'] or 0} బాలింతలు")
    lines.append("")
    lines.append(f"*ఆహారం అందించిన రోజులు:* {r['feeding_days']}")
    b = r["beneficiaries_served"]
    if b["average_per_day"] is not None:
        lines.append(f"*లబ్ధిదారులు:* రోజుకు సగటున {b['average_per_day']} మంది (అత్యధికం {b['highest_day']})")
    lines += ["", "*నిల్వ రిజిస్టర్*"]
    for s in r["stock"]:
        rec = s["received_department"] + s["received_other"]
        line = f"- {it(s['item'])}: ప్రారంభ నిల్వ {_dash(s['opening'])}, వచ్చినది {_n(rec)}, వాడినది {s['used']}"
        if s["expired"]:
            line += f", గడువు ముగిసినది {s['expired']}"
        line += f", ముగింపు నిల్వ {_dash(s['closing'])} {un(s['unit'])}"
        if s["days_of_stock"] is not None:
            line += f" ({s['days_of_stock']} రోజులకు సరిపడా)"
        lines.append(line)
    if r["deliveries"]:
        lines += ["", "*ఈ నెల సరఫరాలు*"]
        for d in r["deliveries"]:
            got = "" if d["received"] is None else f", అందినవి {d['received']}"
            lines.append(f"- {it(d['item'])}: {d['dispatched']} పంపారు{got} ({TE_DELIVERY.get(d['status'], d['status'])})")
    if r.get("thr", {}).get("given"):
        t = r["thr"]
        lines += ["", f"*టేక్-హోమ్ రేషన్:* {t['given']} సార్లు ఇచ్చారు; కుటుంబాలు నిర్ధారించినవి {t['confirmed']}, వివాదం {t['disputed']}, వేచి ఉన్నవి {t['awaiting']}"]
    g = r.get("growth") or {}
    if g.get("children"):
        lines += ["", f"*పిల్లల ఎదుగుదల:* ఈ నెల {g['children']} మందిలో {g['measured_this_month']} మంది బరువు చూశారు; "
                      f"SAM {g['sam']}, MAM {g['mam']}, తక్కువ బరువు {g['underweight']}, ఎదుగుదల లోపం {g['stunted']}, బరువు పెరగనివారు {g['faltering']}"]
    lines += ["", f"*నివేదించిన సమస్యలు:* {len(r['issues'])} ({r['issues_open']} {TE_STATUS['OPEN']})"]
    te_cat = {v[0]: v[1] for v in field_app.ISSUE_CATEGORIES.values()}
    for k, v in r["issue_counts"].items():
        lines.append(f"- {te_cat.get(k, k)}: {v}")
    indents = [s for s in r["stock"] if s["suggested_indent"]]
    if indents:
        lines += ["", "*వచ్చే నెల ఇండెంట్ (సూచన)*"]
        lines += [f"- {it(s['item'])}: {s['suggested_indent']} {un(s['unit'])}" for s in indents]
    lines += ["", "LastMile AI"]
    return "\n".join(lines)


@router.get("/centre/{awc_id}/monthly-report")
def monthly_report(awc_id: str, month: Optional[str] = Query(None, description="YYYY-MM, defaults to the current month")):
    return build_report(awc_id, month)


@router.get("/centre/{awc_id}/monthly-report.csv")
def monthly_report_csv(awc_id: str, month: Optional[str] = Query(None)):
    r = build_report(awc_id, month)
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["AWC", r["awc"]["awc_id"], r["awc"]["awc_name"], "Month", r["month"]])
    w.writerow([])
    w.writerow(["Item", "Unit", "Opening", "Received (department)", "Received (other)", "Used", "Expired",
                "Closing", "Usable closing", "Days of stock", "Feeding days", "Suggested indent"])
    for s in r["stock"]:
        w.writerow([s["item"], s["unit"], s["opening"], s["received_department"], s["received_other"], s["used"],
                    s["expired"], s["closing"], s["usable_closing"], s["days_of_stock"], s["feeding_days"], s["suggested_indent"]])
    w.writerow([])
    w.writerow(["Deliveries dispatched this month"])
    w.writerow(["Item", "Dispatched", "Received", "Status", "Supplier", "Proof", "Dispatched on"])
    for d in r["deliveries"]:
        w.writerow([d["item"], d["dispatched"], d["received"], d["status"], d["supplier"], d["proof"], d["dispatched_on"]])
    w.writerow([])
    w.writerow(["Problems reported"])
    w.writerow(["Date", "Problem", "Item", "Note", "Status", "Resolution"])
    for i in r["issues"]:
        w.writerow([i["created_at"][:10], i["category"], i["item"], i["note"], i["status"], i["resolution"]])
    name = f"awc-{r['awc']['awc_id']}-report-{r['month']}.csv"
    return Response(buf.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{name}"'})
