"""
routers/routes.py — Visiting order for a sector's AWCs, from the department's data
=================================================================================
A supplier's vehicle serves one sector's Anganwadi centres per trip. For a chosen
sector and commodity this works out a short visiting order through every AWC with a
location (nearest-neighbour, then improved with 2-opt), starting from the sector's
centre point: the department's data has no depot or godown location. Road distance
is estimated as straight-line distance x ROAD_FACTOR.

Load per AWC = what was dispatched to it in the latest month of the inventory logs.
Supplier, driver and vehicle come from the department's supplier file for that
sector and supply line (eggs: phase 1 line, E1).
"""

import math

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from db.engine import query
from routers import planning_data as pdata

router = APIRouter()

ROAD_FACTOR = 1.3          # road km per straight-line km
SPEED_KMPH = 25.0          # rural roads, loaded vehicle
STOP_MINUTES = 10          # unloading and counting at each AWC
WEATHER = {"Clear": 1.0, "Rain": 1.3, "Heavy Rain": 1.6, "Flood": 2.0}
SUPPLY_LINE = {"Eggs": "E1", "BS Kit": "BS Kit"}


def _km(a, b) -> float:
    (lat1, lon1), (lat2, lon2) = a, b
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * 6371.0 * math.asin(math.sqrt(h)) * ROAD_FACTOR


def _length(points, order, start) -> float:
    path = [start] + [points[i] for i in order]
    return sum(_km(path[i], path[i + 1]) for i in range(len(path) - 1))


def _nearest_neighbour(points, start) -> list[int]:
    left, here, order = set(range(len(points))), start, []
    while left:
        nxt = min(left, key=lambda i: _km(here, points[i]))
        order.append(nxt)
        left.remove(nxt)
        here = points[nxt]
    return order


def _two_opt(points, order, start) -> list[int]:
    best, improved = order[:], True
    while improved:
        improved = False
        for i in range(len(best) - 1):
            for j in range(i + 1, len(best)):
                cand = best[:i] + best[i:j + 1][::-1] + best[j + 1:]
                if _length(points, cand, start) < _length(points, best, start) - 1e-9:
                    best, improved = cand, True
    return best


class RouteRequest(BaseModel):
    sector_id: str
    commodity: str = "Eggs"
    weather_condition: str = "Clear"


@router.get("/districts")
def districts():
    """District -> sectors (with project and AWC count), from the department's AWC master."""
    rows = query("""
        SELECT District AS district, SectorID AS sector_id, Sector AS sector, ProjectName AS project, COUNT(*) AS awcs
        FROM awc_master WHERE SectorID != '' GROUP BY District, SectorID, Sector, ProjectName
        ORDER BY District, ProjectName, Sector
    """)
    out: dict = {}
    for r in rows:
        out.setdefault(r["district"], []).append({k: r[k] for k in ("sector_id", "sector", "project", "awcs")})
    return [{"district": d, "sectors": s} for d, s in out.items()]


@router.post("/optimise")
def optimise(req: RouteRequest):
    if req.commodity not in SUPPLY_LINE:
        raise HTTPException(status_code=400, detail=f"commodity must be one of {list(SUPPLY_LINE)}")
    awcs = query("""
        SELECT m.AWCID AS id, m.AWCName AS name, m.Sector AS sector, m.ProjectName AS project, m.District AS district,
               a.lat, a.lon, a.geo_confidence
        FROM awc_master m LEFT JOIN awc a ON a.awc_id = m.AWCID
        WHERE m.SectorID = ? ORDER BY m.AWCID
    """, (str(req.sector_id),))
    if not awcs:
        raise HTTPException(status_code=404, detail=f"Sector {req.sector_id} is not in the AWC master")

    # Load: latest month's dispatch per AWC for this commodity.
    d = pdata.filtered(sector_id=req.sector_id, commodity=req.commodity)
    ms = pdata.months()
    load, load_month = {}, None
    if len(d) and ms:
        last = d[d["month"] == ms[-1]]
        load = last.groupby("AWCID")["dispatched"].sum().to_dict()
        load_month = str(ms[-1])

    located = [a for a in awcs if a["lat"] is not None and a["lon"] is not None]
    missing = [{"id": a["id"], "name": a["name"]} for a in awcs if a not in located]
    if not located:
        raise HTTPException(status_code=422, detail="None of this sector's AWCs has a location yet (see Location Check).")
    points = [(a["lat"], a["lon"]) for a in located]
    start = (sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points))
    order = _two_opt(points, _nearest_neighbour(points, start), start) if len(points) > 2 else list(range(len(points)))
    code_order = list(range(len(points)))  # AWC code order, as a list is often worked through
    total = _length(points, order, start)
    by_code = _length(points, code_order, start)

    route, here, cum = [], start, 0.0
    for n, i in enumerate(order, 1):
        a = located[i]
        leg = _km(here, points[i])
        cum += leg
        here = points[i]
        route.append({"order": n, "id": a["id"], "name": a["name"], "lat": a["lat"], "lon": a["lon"],
                      "geo_confidence": a["geo_confidence"], "leg_km": round(leg, 2), "cumulative_km": round(cum, 2),
                      "load": round(float(load.get(a["id"], 0)))})

    sv = query("""
        SELECT SupplierID, SupplierName, DriverName, VehicleNumber FROM supplier_vehicle
        WHERE SectorID = ? AND SupplyItem = ? ORDER BY SupplierID LIMIT 1
    """, (str(req.sector_id), SUPPLY_LINE[req.commodity]))
    factor = WEATHER.get(req.weather_condition, 1.0)
    hours = total / SPEED_KMPH * factor + len(route) * STOP_MINUTES / 60
    first = awcs[0]
    return {
        "sector_id": str(req.sector_id), "sector": first["sector"], "project": first["project"], "district": first["district"],
        "commodity": req.commodity, "unit": pdata.UNITS[req.commodity],
        "start": {"lat": round(start[0], 6), "lon": round(start[1], 6), "label": "Sector centre (no depot location in the data)"},
        "optimised_route": route, "centres_without_location": missing,
        "total_distance_km": round(total, 1), "awc_order_distance_km": round(by_code, 1),
        "distance_saved_km": round(max(0.0, by_code - total), 1),
        "estimated_hours": round(hours, 1), "weather_condition": req.weather_condition, "weather_factor": factor,
        "load_month": load_month, "total_load": round(float(sum(r["load"] for r in route))),
        "supplier": ({"id": sv[0]["SupplierID"], "name": sv[0]["SupplierName"], "driver": sv[0]["DriverName"],
                      "vehicle": sv[0]["VehicleNumber"]} if sv else None),
        "method": f"Nearest neighbour then 2-opt; road km = straight-line km x {ROAD_FACTOR}; "
                  f"{SPEED_KMPH:g} km/h and {STOP_MINUTES} min per stop.",
    }


@router.get("/live-map")
def live_map():
    """Each sector's centre point and AWC count, for the overview map."""
    return query("""
        SELECT m.SectorID AS sector_id, m.Sector AS sector, m.ProjectName AS project, m.District AS district,
               AVG(a.lat) AS lat, AVG(a.lon) AS lon, COUNT(*) AS awcs
        FROM awc_master m LEFT JOIN awc a ON a.awc_id = m.AWCID
        WHERE m.SectorID != '' GROUP BY m.SectorID HAVING AVG(a.lat) IS NOT NULL
    """)
