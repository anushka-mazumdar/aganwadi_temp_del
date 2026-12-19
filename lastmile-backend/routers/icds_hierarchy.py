"""
ICDS Administrative Hierarchy
=============================
State -> District -> ICDS Project -> Sector -> Anganwadi Centre, built from the
AWCs that appear in the supply movement data and the statewide AWC master
(sector names come from the AWC sector master when it has them).
"""

from typing import Optional

from fastapi import APIRouter, Header, Query

from routers import supply_chain as sc

router = APIRouter()


def _tree(authorization):
    return sc.hierarchy(authorization=authorization)


@router.get("/hierarchy")
def get_hierarchy(authorization: Optional[str] = Header(default=None)):
    """The complete 5-level hierarchy tree."""
    return _tree(authorization)


@router.get("/hierarchy/districts")
def get_districts(authorization: Optional[str] = Header(default=None)):
    t = _tree(authorization)
    return {"state": t["state"], "districts": [d["name"] for d in t["districts"]]}


@router.get("/hierarchy/projects")
def get_projects(district: Optional[str] = None, authorization: Optional[str] = Header(default=None)):
    t = _tree(authorization)
    return {"district": district, "projects": [{"name": p["name"], "district": d["name"]} for d in t["districts"]
                                                if not district or d["name"].lower() == district.lower() for p in d["projects"]]}


@router.get("/hierarchy/sectors")
def get_sectors(district: Optional[str] = None, project: Optional[str] = Query(None, alias="project"),
                authorization: Optional[str] = Header(default=None)):
    t = _tree(authorization)
    out = [{"name": s["name"], "project": p["name"], "district": d["name"]}
           for d in t["districts"] if not district or d["name"].lower() == district.lower()
           for p in d["projects"] if not project or p["name"].lower() == project.lower()
           for s in p["sectors"]]
    return {"district": district, "project": project, "sectors": out}


@router.get("/hierarchy/awcs")
def get_awcs(district: Optional[str] = None, project: Optional[str] = Query(None, alias="project"),
             sector: Optional[str] = None, authorization: Optional[str] = Header(default=None)):
    t = _tree(authorization)
    out = [{**a, "sector": s["name"], "project": p["name"], "district": d["name"]}
           for d in t["districts"] if not district or d["name"].lower() == district.lower()
           for p in d["projects"] if not project or p["name"].lower() == project.lower()
           for s in p["sectors"] if not sector or s["name"].lower() == sector.lower()
           for a in s["awcs"]]
    return {"district": district, "project": project, "sector": sector, "awcs": out}
