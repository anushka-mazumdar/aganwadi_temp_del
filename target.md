# LastMile AI: Project Target

## 1. Project Target

Make sure the supplementary nutrition meant for children, pregnant women and lactating mothers in Andhra Pradesh actually reaches them, and prove it at every step.

Concretely, LastMile AI should let the Women Development & Child Welfare (WD&CW) Department:

- **Know, not assume, what reached each Anganwadi centre (AWC) and each family**: every delivery confirmed by the centre, and take-home ration confirmed by the mother.
- **Pay suppliers only for what was received** ("pay on proof").
- **Act before children go without**: warn about stock-outs and expiring stock, plan supplies for hard-to-reach centres before the monsoon, and flag malnourished children so their families get priority.
- **Save the Anganwadi worker's time**: a Telugu mobile app that works offline and produces her monthly report in one tap.
- **Run on the department's own data**: any new dataset can be loaded and checked without code changes.

**Near-term goal:** a working pilot at 2–3 Anganwadi centres for the department's evaluation, with every screen using real department records, published government data, or what workers record in the app. No simulated figures are shown.

## 2. Problem Statement

Supplies (Balamrutham, eggs, milk, rice, dal, oil, BS kits) leave suppliers on paper, but **there is no reliable proof of what reaches the Anganwadi centre, or the family**. The data the department already holds shows the size of the gap:

| Evidence | Finding |
|---|---|
| Department BS Kit records (Srikakulam, Aug 2025) | 18 of 44 dispatched deliveries (41%) have **no receipt confirmation**; one centre received 0 of 9 kits |
| CAG AP Report No. 5 of 2025 (2019–22) | **36%** of milk indent not supplied in audited projects, **54–60%** in tribal projects (Hukumpeta, Dumbriguda, Paderu); **26%** of Balamrutham statewide; in the worst month (Mar 2021) about **11.7 lakh** children missed Balamrutham |
| AP GIS infrastructure survey (55,569 AWCs) | **7,124** centres have no electricity (milk and eggs cannot be kept), **19,619** have insecure storage, **5,388** have unreliable GPS locations |
| Poshan Tracker (Dec 2023) | AP: take-home ration given 21+ days to only **25%**; **19%** of children stunted |

**Why it persists:**
1. Confirmation stops at dispatch: no one systematically checks receipt at the centre or the household.
2. Suppliers are paid on dispatch, not on proof of delivery.
3. Problems surface months later in audits, too late to help the children affected.
4. The existing "risk" scores ignore remoteness, so tribal areas with the worst shortfalls look low-risk (Spearman 0.07 against real CAG shortfalls).
5. Anganwadi workers spend hours copying registers, often on basic phones with poor network, in English-first tools.

## 3. Steps to Complete

### Completed ✅

| # | Task |
|---|---|
| 1 | **Real-data dashboard**: the dashboard runs only on department records and published government data (CAG audit, Rajya Sabha AWC counts, Poshan Tracker, AP GIS), with the source shown on every figure |
| 2 | **Data Manager**: upload any new department file (CSV / Excel), check every row, append or replace, back up the old file and restore it; every screen updates with the new data |
| 3 | **Receipt confirmation**: Anganwadi workers confirm deliveries with one key press in Telugu; unconfirmed deliveries escalate to the supervisor (72 h) and CDPO (7 days) |
| 4 | **Pay-on-Proof**: suppliers paid only for what centres confirm; the rest held or deducted, by driver and vehicle |
| 5 | **Telugu worker app** (`/aww`): basic phones, offline entry, deliveries, stock and problems |
| 6 | **Delivery handshake**: the worker gives the driver a 6-digit code after counting the stock, so neither can fake a delivery |

### Today ✅

| # | Task |
|---|---|
| 7 | **Stock-out early warning**: days of stock left per item and a suggested indent for next month |
| 8 | **Expiry tracking**: first-expiry-first-out alerts, including stock that will not be used in time |

### Remaining ⏳

**Features**

| # | Task |
|---|---|
| 9 | **One-tap monthly report**: built from the worker's entries (print, WhatsApp, CSV) |
| 10 | **Families confirm take-home ration** by phone, completing the chain supplier → driver → centre → family |
| 11 | **Growth monitoring (WHO standards)**: flags SAM, MAM, underweight, stunting and children not gaining weight; their mothers get priority ration |
| 12 | **Nutrition Impact**: shortfalls shown as the children and mothers affected |
| 13 | **Hard-to-reach score and monsoon plan**: score checked against CAG shortfalls; stock remote centres before the rains |
| 14 | **Storage Fit**: delivery schedule matched to each centre's storage; funding priority list for electricity, water and storage |
| 15 | **Location Check**: workers confirm their centre's GPS location |
| 16 | **Weekly brief for CDPOs**: one WhatsApp-ready message per ICDS project, Telugu or English |
| 17 | **Worker login**: one-time code to the worker's phone; each centre's data protected |
| 18 | **Pilot mode**: only real-data pages shown for the evaluation |

**Pilot readiness and pilot**

| # | Task | Why it matters |
|---|---|---|
| 19 | **Officials' login with roles** (admin, CDPO, supervisor) | Data upload and worker-phone registration must be limited to authorised officials |
| 20 | **Worker app opens fully offline** (installable app with offline start-up) | In tribal areas the app must start with no network |
| 21 | **Automatic daily backups and CSV export of field data** | Worker entries must not be lost if the server fails |
| 22 | **Deploy to a server over HTTPS** | Phones must reach the app; GPS sharing needs HTTPS |
| 23 | **Connect an SMS / IVR provider** | Real login codes, delivery confirmations and family calls |
| 24 | **Department approvals** | Consent wording for mothers' phone numbers; handling of children's data |
| 25 | **Content checks** | Native-speaker review of Telugu text; ration norms and referral steps confirmed against current AP Government Orders |
| 26 | **Match the department's report format** | Align the monthly report with the supervisor / Poshan Tracker format |
| 27 | **Train pilot users and run the pilot** | 2–3 AWCs: register workers, train on the app, collect feedback |
| 28 | **Evaluate and report results** | Measure against the success criteria below |

## 4. Execution Track

### Approach

1. **Real data first.** Every number shown comes from department records, published government data (CAG, Rajya Sabha, Poshan Tracker, AP GIS) or worker entries, with its source on screen. Anything simulated is hidden in pilot mode.
2. **Proof at every handover.** Supplier → driver (handshake code) → Anganwadi centre (receipt) → family (take-home ration call). Payment follows proof.
3. **Built for the Anganwadi worker.** Telugu first, one tap, basic phones, works offline, and it must save her time (monthly report) rather than add work.
4. **Turn data into action.** Every alert names who acts and what to do (worker, supervisor, CDPO), and the weekly brief puts it in one message.
5. **Check before trusting.** Scores are validated against real outcomes (CAG), z-scores against WHO reference values, uploads row by row; assumptions (ration norms, Telugu wording) are labelled until verified.
6. **Small, tested steps.** One feature at a time, each with automated tests and a browser check, committed and pushed separately.

### Plan

| Phase | Work | Done when |
|---|---|---|
| **A. Pilot readiness** (tasks 19–21) | Officials' roles and login; lock data upload and worker-phone registration to admins; offline start-up for the worker app; daily backup and export | An official without the right role cannot change data; the worker app opens with the network off; a backup can be restored |
| **B. Deployment** (22–23) | Host backend and frontend on the department-approved server (e.g. the existing Azure VM) behind HTTPS; connect the SMS/IVR provider; switch OTP mode to SMS | Workers log in and confirm deliveries from their own phones over HTTPS with real SMS codes |
| **C. Approvals and content** (24–26) | Consent wording approved; Telugu reviewed; norms and referral steps confirmed; report format matched | Department sign-off recorded |
| **D. Pilot** (27) | Register 2–3 pilot AWCs and workers; train workers, supervisors and the CDPO; run for at least one full month cycle; weekly check-ins and fixes | Workers use the app weekly without help |
| **E. Evaluation** (28) | Compare pilot centres with their own previous records and with similar non-pilot centres | Results report shared with the department |

### Success criteria for the pilot

- **90%+** of deliveries to pilot centres confirmed (receipt or handshake) within 72 hours
- **80%+** of take-home ration handovers answered by families
- Every confirmed shortfall raised as a problem and resolved or escalated within 7 days
- Monthly report produced from the app for every pilot centre, with no paper copying
- Every child at pilot centres weighed monthly, and every SAM/MAM child referred and given priority ration
- Zero stock expiring unnoticed at pilot centres
- Workers and supervisors rate the app as saving them time

### Risks and how they are handled

| Risk | Mitigation |
|---|---|
| Poor network in tribal areas | Offline queue (done) + offline start-up (Phase A) + IVR for basic phones |
| Workers' time and digital skills | Telugu, one-tap screens, training, monthly report saves time |
| Privacy of mothers' and children's data | Consent recorded, numbers masked, consent withdrawal deletes the number, worker login, officials' roles (Phase A) |
| Small real delivery dataset (one district, one month) | Data Manager loads new department data; pilot generates live data |
| Unverified norms and wording | Clearly labelled; confirmed with the department in Phase C |
