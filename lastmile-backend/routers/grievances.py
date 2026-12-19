from fastapi import APIRouter
from pydantic import BaseModel
import re, json
from typing import Optional
from collections import Counter

router = APIRouter()

# ---- NLP Keyword-based categorization (lightweight, no-bandwidth) ----
CATEGORY_KEYWORDS = {
    "Stock_Shortage": ["no stock", "stock finished", "empty", "no ration", "shortage", "depleted", "nil stock",
                       "no eggs", "no food", "no supply", "no kits", "out of stock", "ran out", "run out", "not getting"],
    "Delayed_Delivery": ["late", "delay", "not received", "pending", "waiting", "overdue", "not arrived",
                         "no eggs received", "did not come", "not delivered", "not come"],
    "Poor_Quality_Supply": ["rotten", "expired", "spoiled", "bad quality", "damaged", "smell", "insects",
                            "broken", "cracked"],
    "Partial_Delivery": ["partial", "incomplete", "half", "less quantity", "short supply", "missing items",
                         "received less", "fewer", "less than"],
    "Supplier_Misconduct": ["fraud", "corrupt", "diverted", "missing", "siphoned", "ghost", "fake"],
    "Vehicle_Breakdown": ["vehicle broke", "truck problem", "tyre", "engine", "breakdown", "accident"],
    "Route_Issue": ["road blocked", "flood", "bridge", "inaccessible", "no road", "washed out"]
}

HIGH_RISK_PATTERNS = ["fraud", "corrupt", "diverted", "siphoned", "ghost", "missing for days", "no supply for weeks", "children not receiving", "very urgent", "immediately", "emergency"]

DISTRICTS = [
    "Visakhapatnam", "Vizianagaram", "Srikakulam", "East Godavari",
    "West Godavari", "Krishna", "Guntur", "Prakasam",
    "Nellore", "Kurnool", "Kadapa", "Anantapur", "Chittoor",
    "Alluri Sitharama Raju", "Parvathipuram Manyam"
]


def classify_grievance(text: str):
    text_lower = text.lower()
    scores = {}
    for category, keywords in CATEGORY_KEYWORDS.items():
        scores[category] = sum(1 for kw in keywords if kw in text_lower)

    best_category = max(scores, key=scores.get)
    if scores[best_category] == 0:
        best_category = "General_Complaint"

    is_high_risk = any(p in text_lower for p in HIGH_RISK_PATTERNS)
    sentiment = "Negative" if any(w in text_lower for w in ["urgent", "serious", "not received", "no stock", "please help"]) else "Neutral"

    return best_category, is_high_risk, sentiment


class GrievanceInput(BaseModel):
    text: str
    district: Optional[str] = None
    mandal: Optional[str] = None
    supply_type: Optional[str] = None
    reporter_type: Optional[str] = "Citizen"  # Citizen | Anganwadi_Worker | Field_Staff


@router.post("/analyze")
def analyze_grievance(data: GrievanceInput):
    category, is_high_risk, sentiment = classify_grievance(data.text)

    priority = "Critical" if is_high_risk else ("High" if sentiment == "Negative" else "Medium")
    action = {
        "Stock_Shortage": "Alert district warehouse manager for emergency replenishment",
        "Delayed_Delivery": "Contact transport agency and trigger re-routing",
        "Poor_Quality_Supply": "Initiate quality inspection at source warehouse",
        "Partial_Delivery": "Verify delivery manifest and dispatch remaining stock",
        "Supplier_Misconduct": "Flag for vigilance investigation immediately",
        "Vehicle_Breakdown": "Deploy backup vehicle from nearest depot",
        "Route_Issue": "Activate alternate route plan",
        "General_Complaint": "Route to district supervisor for review"
    }.get(category, "Escalate to district officer")

    # Enhanced POSHAN escalation criteria
    escalate_poshan = (
        is_high_risk or 
        priority == "High" and category in ["Stock_Shortage", "Supplier_Misconduct", "Poor_Quality_Supply"] or
        priority == "Critical"
    )

    return {
        "grievance_category": category,
        "priority_level": priority,
        "is_high_risk": escalate_poshan,  # Display POSHAN escalation status in High Risk field
        "sentiment": sentiment,
        "recommended_action": action,
        "escalate_to_poshan_tracker": escalate_poshan,
        "nlp_summary": f"Grievance classified as '{category}' with {priority} priority. {action}."
    }


NO_DATA = "No grievance records from the department yet."


@router.get("/analytics")
def grievance_analytics():
    """Grievance totals. The department has not shared grievance records yet."""
    return {"available": False, "reason": NO_DATA, "total_grievances": 0, "by_category": {}, "high_risk_districts": {},
            "by_status": {}, "avg_resolution_days": None, "recurring_issues": [], "high_risk_count": 0, "open_count": 0}


@router.get("/high-risk-locations")
def high_risk_locations():
    """Locations with most high-risk grievances (none until grievance records are shared)."""
    return []
