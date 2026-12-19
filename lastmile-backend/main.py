from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
import threading
from contextlib import asynccontextmanager

from routers import inventory, grievances, routes, dashboard, offline_sync, suppliers, icds_shipments, icds_hierarchy, icds_distribution, icds_alerts, icds_integration, icds_forecast, icds_optimization, real_data, public_data, receipts, impact, pay_on_proof, reachability, storage_fit, locations, brief, data_manager, field_app, monthly_report, thr, growth, auth, supply_chain

@asynccontextmanager
async def lifespan(_app):
    # Pre-compute AWC reachability scores in the background so first page loads are fast.
    threading.Thread(target=reachability.warm_cache, daemon=True).start()
    threading.Thread(target=supply_chain.warm, daemon=True).start()
    try:
        official = auth.ensure_state_official()  # first State login, from LASTMILE_STATE_OFFICIAL_PHONE
        print(f"State official login: {auth._mask(official['phone'])}" if official else
              "No State official set: set LASTMILE_STATE_OFFICIAL_PHONE to use Official Login.", flush=True)
    except Exception as e:  # never block start-up
        print("State official not registered:", e)
    yield


app = FastAPI(
    lifespan=lifespan,
    title="LastMile AI - Anganwadi Supply Chain API",
    description="AI-enabled monitoring and predictive analysis for last-mile delivery of essential government supplies (WD&CW Dept)",
    version="2.0.0"
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(inventory.router, prefix="/api/inventory", tags=["Inventory & Demand"])
app.include_router(grievances.router, prefix="/api/grievances", tags=["Grievance NLP"])
app.include_router(routes.router, prefix="/api/routes", tags=["Route Optimisation"])
app.include_router(dashboard.router, prefix="/api/dashboard", tags=["Dashboard Analytics"])
app.include_router(offline_sync.router, prefix="/api/sync", tags=["Offline Sync"])
app.include_router(suppliers.router, prefix="/api/suppliers", tags=["Supplier Risk Management"])
app.include_router(icds_shipments.router, prefix="/api/icds", tags=["ICDS Supply Movement"])
app.include_router(icds_hierarchy.router, prefix="/api/icds", tags=["ICDS Administrative Hierarchy"])
app.include_router(icds_distribution.router, prefix="/api/icds", tags=["ICDS Beneficiary Distribution"])
app.include_router(icds_alerts.router, prefix="/api/icds", tags=["ICDS Alerts"])
app.include_router(icds_integration.router, prefix="/api/icds", tags=["ICDS Integration"])
app.include_router(icds_forecast.router, prefix="/api/icds", tags=["ICDS Forecast"])
app.include_router(icds_optimization.router, prefix="/api/icds", tags=["ICDS Supply Optimization"])
app.include_router(real_data.router, prefix="/api/real-data", tags=["AP WDCW Real Datasets"])
app.include_router(public_data.router, prefix="/api/public-data", tags=["Published Government Benchmarks"])
app.include_router(receipts.router, prefix="/api/receipts", tags=["AWW Receipt Confirmation (IVR)"])
app.include_router(impact.router, prefix="/api/impact", tags=["Nutrition Impact"])
app.include_router(pay_on_proof.router, prefix="/api/pay-on-proof", tags=["Pay-on-Proof Supplier Statements"])
app.include_router(reachability.router, prefix="/api/reachability", tags=["Hard-to-Reach AWCs & Pre-positioning"])
app.include_router(storage_fit.router, prefix="/api/storage-fit", tags=["Storage Fit & Infrastructure Priority"])
app.include_router(locations.router, prefix="/api/locations", tags=["AWW Location Check"])
app.include_router(brief.router, prefix="/api/brief", tags=["Weekly CDPO Action Brief"])
app.include_router(data_manager.router, prefix="/api/data", tags=["Data Manager (upload & validate)"])
app.include_router(field_app.router, prefix="/api/field", tags=["AWW App, Stock Ledger & Handshake"])
app.include_router(monthly_report.router, prefix="/api/field", tags=["AWW Monthly Report"])
app.include_router(thr.router, prefix="/api/thr", tags=["Family THR Confirmation"])
app.include_router(growth.router, prefix="/api/growth", tags=["Growth Monitoring (no department data yet)"])
app.include_router(auth.router, prefix="/api/auth", tags=["Worker & Official Login (OTP)"])
app.include_router(supply_chain.router, prefix="/api/supply", tags=["Supply Tracking, Delay Prediction & Alerts"])


@app.get("/")
def root():
    return {
        "service": "LastMile AI - WD&CW Supply Chain",
        "version": "2.0.0",
        "built_by": "YellowSense Technologies",
        "capabilities": [
            "AI Route Optimisation",
            "Real-time Delivery Monitoring", 
            "Demand Forecasting",
            "Inventory Optimisation",
            "NLP Grievance Analysis",
            "Supplier Risk Management",
            "Offline-first Sync Support"
        ]
    }


@app.get("/api/health")
def health():
    return {"status": "healthy"}

