<p align="center">
  <img src="logo11.png" alt="LastMile AI logo" width="120" />
</p>

<h1 align="center">LastMile AI</h1>

<p align="center">
  AI-enabled monitoring and predictive analysis for last-mile delivery of essential government supplies to Anganwadi centres.<br/>
  Built for the Women Development &amp; Child Welfare (WD&amp;CW) Department, Andhra Pradesh.
</p>

<p align="center">
  <img alt="Python" src="https://img.shields.io/badge/Python-FastAPI-009688?logo=fastapi&logoColor=white" />
  <img alt="React" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" />
  <img alt="Vite" src="https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white" />
  <img alt="scikit-learn" src="https://img.shields.io/badge/ML-scikit--learn-orange" />
</p>

---

## Overview

LastMile AI tracks ICDS supplies from suppliers down to individual Anganwadi centres (AWCs). Today it runs on the WD&CW department's own records for **eggs and BS kits** across all **26 districts and 55,746 AWCs**, and it is built to take rice, dal, oil, milk and Balamrutham as soon as their dispatch records are shared. It:

- shows what was **indented, dispatched and confirmed received** at every level (State → District → Project → Sector → AWC)
- flags deliveries that are **late or not confirmed**, and suppliers that deliver short
- **forecasts next month's indent** per AWC and commodity
- plans a **visiting order** for each sector's AWCs with the supplier's own vehicle

## Department data

Four files from the department drive the app:

| File | What it holds | Rows loaded |
|---|---|---|
| WDCW AWC master | AWC → sector, project, district, GPS | 55,746 AWCs, 26 districts, 257 projects |
| Supplier vehicle details | Supplier, driver and vehicle per sector and supply line (BS Kit, eggs phases 1–4) | 10,961 |
| Commodity inventory log | BS-kit indent, dispatch and receipt per AWC, Aug–Oct 2025 | 167,099 |
| Commodity inventory log (eggs) | Egg indent, dispatch and receipt per AWC and phase, Aug–Oct 2025 | 668,396 |

`python -m db.official_data <folder with the four unzipped files>` converts them into `lastmile-backend/data/` (`awc_master.csv`, `supplier_vehicle.csv`, `commodity_inventory_bskit.csv.gz`, `commodity_inventory_eggs.csv.gz`, and `supply_movements.csv.gz` with one row per dispatch). The SQLite database is rebuilt from them on the next start. These four files are the only data in the repository. GPS comes from the AWC master: 939 AWCs have no point and 1,244 have a point more than 15 km from the rest of their sector; both groups are listed on **Location Check**.

Points to check with the department: exact duplicate rows (38 kit, 158 egg) are dropped; six records show twice the dispatched quantity received; some suppliers appear under more than one ID; one supplier's receipts are about half of its dispatches. There is no expected-delivery time in the logs, so a delivery counts as late after 72 hours until the department confirms its norm.

## Built for officials and Anganwadi centres

These modules run on the department's records, not simulated data. Each cites its source on screen.

| Module | What it does |
|---|---|
| **Weekly Brief** | One WhatsApp-ready message a week per ICDS project (Telugu or English) ranking what the CDPO should do |
| **Receipt Confirmation** | Anganwadi workers confirm deliveries from any phone with one key press (Telugu IVR): 1 = all, 2 = less, 3 = nothing. Unanswered deliveries escalate to the supervisor (72 h) and CDPO (7 days) |
| **Nutrition Impact** | BS Kits missing or unconfirmed at each AWC, largest first (children and mothers affected once beneficiary counts are shared) |
| **Pay-on-Proof** | Supplier payment released only for confirmed receipts; held or deducted otherwise, by driver and vehicle |
| **Location Check** | Workers confirm their centre's GPS once; accepted points update maps and routes |

### No department data yet

These screens stay in the menu but say **"No department data yet"** until the department shares what they need:

| Screen | Needs |
|---|---|
| **Hard-to-Reach & Monsoon** | Distance from the mandal centre, beneficiary counts, electricity and building type per AWC |
| **Storage Fit** | Infrastructure survey per AWC (electricity, drinking water, building type, compound wall) |
| Worker app **Children** tab | Child growth records and the growth reference tables |
| Past shortfalls (Nutrition Impact), Balamrutham / milk / Poshan panels (Dashboard) | Published CAG audit and Poshan Tracker figures |
| Children and women affected (Nutrition Impact, Weekly Brief, Monthly Report) | Beneficiary counts per AWC |

Worker responses are stored in `lastmile-backend/data/receipts.db` and `field_reports.db` (created automatically, not committed). Ration norms used for "meals missed" and the Telugu templates are marked for verification before official use.

## Loading new data (Data Manager)

Open **Data Manager** in the sidebar to load new department files (CSV or Excel) for deliveries, the AWC sector master, supplier/vehicle assignments or egg deliveries:

1. Download the template if needed, pick the file and press **Check file**. Column names (e.g. `AWC Code`, `awc_id`) and date formats (epoch, `2025-09-04`, `04-09-2025`) are matched automatically, and every row is checked.
2. Choose **Add to existing data** (same AWC + item + month is updated) or **Replace**, then load. Rows with errors can be skipped.
3. The previous file is backed up, the database is rebuilt and every screen updates. Any backup can be restored from the dataset card.

Set `LASTMILE_DATA_DIR` to keep the data folder somewhere else (for example a mounted volume on the server).

## Supply tracking, delay prediction and alerts (PoC scope)

The department's PoC requirement asks to track supplies to every Anganwadi Centre, predict delays, alert officials and show it at State, District, Project, Sector and AWC level. One engine (`routers/supply_chain.py`) does this from a single movement file, `lastmile-backend/data/supply_movements.csv.gz` (one row per dispatch, built from the egg and BS-kit inventory logs, with worker confirmations from the app and IVR applied on top).

Everything is **calculated** from the file, nothing is stored as a label, so a new file changes every screen:

| Page | What it shows |
|---|---|
| **Supply Status** (`/supply`) | Drill-down State → District → ICDS Project → Sector → AWC: On Time / Delayed / Delivered, on-time delivery % against the 95% target, alerts, monthly trend, and each dispatch's journey |
| **Live Tracking** | Every dispatch with its stage, status and delay risk |
| **Delay Prediction** | A model trained on the file's own delivery history; dispatches likely to be late, with reasons; what-if check for a planned dispatch |
| **Alert Center** | Delayed, predicted-late, short delivery and unconfirmed-receipt alerts, each sent to the right level (Supervisor < 24 h, CDPO/BCA < 72 h, DCDA < 7 days, then State) |
| **Beneficiary Distribution**, **Civil Supplies & POSHAN** | Empty until hand-out to beneficiaries or a Civil Supplies feed is recorded; the inventory logs stop at receipt at the AWC |

**BS kits only:** Supply Status can also run on the department's BS-kit delivery records alone, with worker confirmations from the app, IVR and handshake applied (`?source=department`). The main Dashboard shows a supply snapshot for the logged-in official's area.

**What to ask the department for:** the **Data Request** page (`/data-request`) lists each dataset, its fields, what it unlocks and a CSV template; print it and send it.

**Real data:** in **Data Manager → Supply movements**, download the template, upload the department's file (column names such as `challan_no`, `awc_code`, `dispatch_date` are matched automatically; commodity names like "palm oil" are normalised) and load it. Status, the model, stock, alerts and every level recalculate immediately. Only `MovementID`, `Commodity`, `AWCID`, `Quantity` and `DispatchTime` are required; names, project, sector and beneficiaries come from the AWC master.

### Official logins (role-based)

| Role | Sees |
|---|---|
| Sector Supervisor | their sector |
| CDPO / BCA | their ICDS project |
| DCDA / DPA | their district |
| State IT Team / Department | the whole state |

Officials log in at **Official Login** (`/login`) with their mobile number and a one-time code (12 hours). Supply Status, Tracking, Alerts and Distribution are then limited to their area, and the server refuses requests outside it. Only an official whose area covers it can register a worker phone or a junior official (`PUT /api/auth/officials`). The first State login comes from `LASTMILE_STATE_OFFICIAL_PHONE` (and optionally `LASTMILE_STATE_OFFICIAL_NAME`), registered at start-up; that official then adds district, project and sector officials.

| Setting | Default | Meaning |
|---|---|---|
| `LASTMILE_OFFICIAL_LOGIN` | `optional` | `required` makes the supply screens refuse visitors who are not logged in |

## Pilot at Anganwadi centres

| Page | Who | What |
|---|---|---|
| `/aww` | Anganwadi worker (phone) | Telugu-first app: confirm deliveries, record stock received and daily use, report problems, confirm location. Works offline and sends when the network returns. |
| `/driver` | Supplier's driver (phone) | Close a delivery with the 6-digit code the worker gives after counting the stock |
| **Pilot Centres** (sidebar) | CDPO / supervisor | Choose the pilot AWCs; see pending deliveries, stock-out alerts with suggested indent, open problems and last activity; resolve problems |

Also on the worker app: a **Ration** tab (families confirm take-home ration by phone), a **Children** tab (growth monitoring; no department data yet), expiry alerts, and a one-tap **monthly report** (`/report/<AWC code>`).

### Worker login

An official (Supervisor or above, for that centre) registers each pilot worker's mobile number on **Pilot Centres**. She logs in to `/aww` with her centre code and a 6-digit one-time code, and stays logged in on that phone for 30 days. Her centre's data (handshake codes, stock, mothers, children) needs that login.

| Setting | Default | Meaning |
|---|---|---|
| `LASTMILE_OTP_MODE` | `demo` | No SMS provider is connected yet, so the login code is shown on screen (labelled). Set to `sms` after connecting a provider in `routers/auth.py` (`_send_sms`). |
| `LASTMILE_STATE_OFFICIAL_PHONE` | (none) | Mobile number of the first State official, registered at start-up. |
| `LASTMILE_REQUIRE_LOGIN` | `1` | Set to `0` only for local development. |

### Data banners

Every page is shown. Pages calculated from the movement file say which file and date they use.

## Other modules


| Module | What it does |
|---|---|
| **Dashboard** | State-wide operations from the department records and published audits |
| **AWC Directory** | Searchable map of Anganwadi centres with infrastructure details |
| **Demand Forecast** | Next month's egg and BS-kit indent for every district, project, sector and AWC (method below) |
| **Inventory & Demand** | Indent, dispatch and confirmed receipt by month at every level, and dispatches awaiting confirmation |
| **Supply Optimisation** | Sectors whose supplier delivered under 85% of the indent, with a better-performing supplier nearby where one exists |
| **Route Optimiser** | Visiting order through a sector's AWCs, with the supplier's vehicle and last month's load |
| **Supplier Risk Management** | Every egg and BS-kit supplier scored on what the AWCs confirmed receiving |
| **Grievance Analyzer** | Classifies and prioritises grievance text; totals appear once grievance records are shared |
| **Offline Sync** | Offline-first sync support for field workers with poor connectivity |

## Tech stack

- **Backend:** Python, FastAPI, Uvicorn, pandas, NumPy, SQLite
- **Machine learning:** scikit-learn
- **Frontend:** React 19, Vite, React Router, Recharts, Leaflet / React-Leaflet, Lucide icons
- **Deployment:** Azure VM (shell scripts included)

## Project structure

```
LastMile-AI-main/
├── lastmile-backend/          # FastAPI service
│   ├── main.py                # App entry point, registers all routers
│   ├── routers/               # API endpoints (deliveries, inventory, routes, icds_*, ...)
│   ├── db/                    # SQLite build, department-file converter (official_data.py), parsers
│   ├── data/                  # Department datasets (CSV / CSV.gz), public data and SQLite database
│   ├── tests/                 # pytest tests
│   └── requirements.txt
├── lastmile-frontend/         # React + Vite web app
│   └── src/
│       ├── pages/             # One page per module
│       ├── components/        # Layout, header, hierarchy selector
│       └── services/api.js    # API client
├── deploy-production.sh       # Deploy to an Azure VM
├── azure-setup.sh / vm-init-script.sh
├── TESTING_GUIDE.md           # Manual test cases
└── DEPLOYMENT_*.md            # Deployment notes and fix logs
```

## Getting started

### Quick start on Windows

After cloning or pulling, double-click **`start-lastmile.bat`** in the project folder. It opens two windows (backend and frontend) and then opens http://localhost:5173 in your browser. Keep both windows open while you use the app. The first run installs packages, which takes a few minutes.

You need [Python 3.10+](https://www.python.org/downloads/) (tick "Add python.exe to PATH" during install) and [Node.js LTS](https://nodejs.org/).

### Manual start

### Prerequisites

- Python 3.10+
- Node.js 18+ and npm

### 1. Run the backend

```bash
cd lastmile-backend
python -m venv venv
# Windows:
venv\Scripts\activate
# macOS / Linux:
source venv/bin/activate

pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

The API runs at http://localhost:8000. Interactive API docs are at http://localhost:8000/docs.

Optional steps:

```bash
python -m db.official_data <folder>   # convert new department files into data/
python -m db.build                    # rebuild the SQLite database (data/lastmile.db) from the CSVs
pytest                    # run the tests
```

### 2. Run the frontend

In a second terminal:

```bash
cd lastmile-frontend
npm install
npm run dev
```

Open the URL Vite prints (usually http://localhost:5173).

When opened on `localhost`, the frontend calls the backend at `http://localhost:8000/api`. To point it at a different backend, create `lastmile-frontend/.env`:

```
VITE_API_BASE=http://<your-server>:8000/api
```

## API overview

All endpoints are prefixed with `/api`. Full details are in the Swagger docs at `/docs`.

| Prefix | Area |
|---|---|
| `/api/dashboard` | Dashboard analytics |
| `/api/inventory` | Supply position (indent, dispatch, receipt) and unconfirmed dispatches |
| `/api/routes` | Districts and sectors, visiting order for a sector |
| `/api/grievances` | Grievance NLP |
| `/api/suppliers` | Supplier risk management |
| `/api/icds` | ICDS shipments, hierarchy, distribution, alerts, integration, forecast, optimisation |
| `/api/real-data` | Real AP WD&CW datasets |
| `/api/sync` | Offline sync |
| `/api/public-data` | CAG, Rajya Sabha and Poshan Tracker benchmarks (not loaded: answers "no data yet") |
| `/api/receipts` | AWW receipt confirmation (IVR) |
| `/api/impact` | Nutrition impact (meals missed) |
| `/api/pay-on-proof` | Supplier payment statements |
| `/api/reachability` | Hard-to-reach score, validation and pre-positioning plan |
| `/api/storage-fit` | Delivery plans and infrastructure funding priority |
| `/api/locations` | AWW location check |
| `/api/brief` | Weekly CDPO action brief |
| `/api/health` | Health check |

Example:

```bash
curl http://localhost:8000/api/health
# {"status":"healthy"}
```

## Methods

- **Forecast:** next month's indent = 50% of the latest month + 30% of the month before + 20% of the month before that.
- **Risk band:** share of last month's indent the AWCs confirmed receiving: below 70% Critical, 70–85% High, 85–95% Medium, otherwise Low. Dispatches with no receipt yet count as not received.
- **Supplier risk:** 40% gap to 95% received in full, 35% quantity shortfall (25% short = full gap), 25% gap to 90% on time (received within 72 hours, an assumption).
- **Supplier review:** sectors under 85% of indent received; an alternative is suggested only if it does at least 10 points better and already serves 3 or more sectors in the same project, or else the same district. Capacity and contract terms must be checked before any change.
- **Route planner:** starts from the sector's centre point (the data has no depot location), nearest-neighbour order improved with 2-opt; road km = straight-line km × 1.3; 25 km/h and 10 minutes per stop, scaled for weather.
- **Delay prediction:** logistic regression trained on the movement file's own history, retrained when new data is loaded.

## Deployment

Scripts for deploying to an Azure VM are in the repo root:

```bash
./deploy-production.sh <VM_IP> <SSH_KEY_PATH>
```

See `DEPLOYMENT_FIXES.md` and `DEPLOYMENT_SUCCESS_LOG.md` for deployment notes, and `TESTING_GUIDE.md` for the test cases.

## About

Built by **YellowSense Technologies**.
