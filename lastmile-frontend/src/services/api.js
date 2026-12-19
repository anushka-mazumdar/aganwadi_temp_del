const BASE = (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.VITE_API_BASE)
  ? import.meta.env.VITE_API_BASE
  : (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? 'http://localhost:8000/api'
      : 'http://4.213.209.153:8000/api')

// Worker app login token, sent with every request once set.
let authToken = null
const authHeaders = () => (authToken ? { Authorization: `Bearer ${authToken}` } : {})

// Use the server's error message (FastAPI "detail") when there is one; keep the status code.
async function failure(res) {
  let detail = ''
  try { detail = (await res.json()).detail } catch { /* not JSON */ }
  const err = new Error(typeof detail === 'string' && detail ? detail : `HTTP ${res.status}`)
  err.status = res.status
  return err
}

async function get(path) {
  const res = await fetch(`${BASE}${path}`, { headers: authHeaders() })
  if (!res.ok) throw await failure(res)
  return res.json()
}

async function upload(path, file) {
  const form = new FormData()
  form.append('file', file)
  const res = await fetch(`${BASE}${path}`, { method: 'POST', body: form, headers: authHeaders() })
  if (!res.ok) throw await failure(res)
  return res.json()
}

async function put(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw await failure(res)
  return res.json()
}

async function post(path, body) {
  const res = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw await failure(res)
  return res.json()
}

const toQuery = (params = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString()
  return q ? `?${q}` : ''
}

export const api = {
  // Supply tracking, delay prediction, stock and alerts (all from the movement file)
  getSupplyOverview: (params) => get(`/supply/overview${toQuery(params)}`),
  getSupplyMovements: (params) => get(`/supply/movements${toQuery(params)}`),
  getSupplyMovement: (id) => get(`/supply/movements/${encodeURIComponent(id)}`),
  getSupplyStock: (params) => get(`/supply/stock${toQuery(params)}`),
  getSupplyModel: () => get('/supply/model'),
  predictSupplyDelay: (body) => post('/supply/predict', body),
  getSupplyHierarchy: () => get('/supply/hierarchy'),
  getSupplyStatus: () => get('/supply/status'),
  // Official login (Supervisor, CDPO/BCA, DCDA/DPA, State)
  officialRequestOtp: (phone) => post('/auth/official/request-otp', { phone }),
  officialVerifyOtp: (phone, code) => post('/auth/official/verify-otp', { phone, code }),
  officialMe: () => get('/auth/official/me'),
  getOfficials: () => get('/auth/officials'),
  setOfficial: (body) => put('/auth/officials', body),

  docsUrl: `${BASE.replace(/\/api$/, '')}/docs`,
  getLiveFeed: () => get('/supply/movements?open_only=true&limit=12').then(d => ({
    total: d.total,
    deliveries: d.shipments.map(s => ({
      id: s.shipment_id, district: s.district, supply_type: s.commodity, risk_score: s.delay_risk,
      risk_level: s.delay_risk_level, status: s.status === 'On Time' ? 'In_Transit' : s.status,
      beneficiaries: null, timestamp: s.last_updated, awc: s.destination_name, stage: s.current_stage,
    })),
  })),
  analyzeGrievance: (data) => post('/grievances/analyze', data),
  getGrievanceAnalytics: () => get('/grievances/analytics'),
  getHighRiskLocations: () => get('/grievances/high-risk-locations'),
  optimiseRoute: (data) => post('/routes/optimise', data),
  getRouteDistricts: () => get('/routes/districts'),
  getLiveMapData: () => get('/routes/live-map'),
  getSupplyPosition: (params) => get(`/inventory/position${toQuery(params)}`),
  getUnconfirmedDispatches: (params) => get(`/inventory/unconfirmed${toQuery(params)}`),
  // Supplier Risk Management APIs
  getSupplierRiskData: () => get('/suppliers/supplier-risk-data'),
  getSupplierAlerts: () => get('/suppliers/supplier-alerts'),
  getSupplierPerformance: () => get('/suppliers/supplier-performance'),
  getSupplierTrends: () => get('/suppliers/supplier-trends'),
  getSupplierAnalysis: (supplierId) => get(`/suppliers/supplier-analysis/${supplierId}`),
  // ICDS Supply Movement Tracking (Priority 2)
  getIcdsShipments: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v))
    ).toString()
    return get(`/icds/shipments${qs ? '?' + qs : ''}`)
  },
  getIcdsShipment: (id) => get(`/icds/shipments/${id}`),
  getIcdsKpis: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v))
    ).toString()
    return get(`/icds/kpis${qs ? '?' + qs : ''}`)
  },
  // ICDS Administrative Hierarchy (Priority 3)
  getIcdsHierarchy: () => get('/icds/hierarchy'),
  // ICDS Beneficiary Distribution Tracking (Priority 5)
  getIcdsDistribution: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v))
    ).toString()
    return get(`/icds/distribution${qs ? '?' + qs : ''}`)
  },
  getIcdsDistributionSummary: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v))
    ).toString()
    return get(`/icds/distribution/summary${qs ? '?' + qs : ''}`)
  },
  getIcdsDistributionByAwc: (anganwadiId) =>
    get(`/icds/distribution/by-awc/${encodeURIComponent(anganwadiId)}`),
  getIcdsDistributionDetail: (distributionId) =>
    get(`/icds/distribution/${encodeURIComponent(distributionId)}`),
  // ICDS Centralized Alert Orchestrator (Priority 6)
  getIcdsAlerts: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v))
    ).toString()
    return get(`/icds/alerts${qs ? '?' + qs : ''}`)
  },
  getIcdsAlertsSummary: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v))
    ).toString()
    return get(`/icds/alerts/summary${qs ? '?' + qs : ''}`)
  },
  getIcdsAlertDetail: (alertId) =>
    get(`/icds/alerts/${encodeURIComponent(alertId)}`),
  // ICDS Integration Layer (Priority 7)
  getCivilSuppliesAllocations: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v))
    ).toString()
    return get(`/icds/integration/civil-supplies/allocations${qs ? '?' + qs : ''}`)
  },
  getPoshanBeneficiaries: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v))
    ).toString()
    return get(`/icds/integration/poshan/beneficiaries${qs ? '?' + qs : ''}`)
  },
  getIntegrationStatus: () => get('/icds/integration/status'),
  // Forecast and supplier review, from the department inventory logs
  getForecasts: (params) => get(`/icds/forecast${toQuery(params)}`),
  getForecastSummary: (params) => get(`/icds/forecast/summary${toQuery(params)}`),
  getAwcForecast: (awcId) => get(`/icds/forecast/awc/${encodeURIComponent(awcId)}`),
  getOptimizationPlan: (params) => get(`/icds/optimization/plan${toQuery(params)}`),
  getOptimizationSummary: (params) => get(`/icds/optimization/summary${toQuery(params)}`),

  getRealStats: () => get('/real-data/stats'),
  getRealOperations: () => get('/dashboard/real-operations'),
  getCagMilk: () => get('/public-data/cag/milk'),
  getCagBalamrutham: () => get('/public-data/cag/balamrutham'),
  getPoshanAp: () => get('/public-data/poshan/ap'),

  // AWW missed-call / IVR receipt confirmation
  getPendingReceipts: () => get('/receipts/pending'),
  getReceiptSummary: () => get('/receipts/summary'),
  getReceiptConfirmations: () => get('/receipts/confirmations'),
  confirmReceiptIvr: (payload) => post('/receipts/ivr', payload),

  // Nutrition impact (meals missed)
  getImpactCurrent: () => get('/impact/current'),
  getImpactHistorical: () => get('/impact/historical'),

  // Pay-on-proof supplier statements
  getPayOnProofSuppliers: () => get('/pay-on-proof'),
  getPayOnProofStatement: (supplierId, rate) =>
    get(`/pay-on-proof/${encodeURIComponent(supplierId)}${rate ? `?rate=${rate}` : ''}`),

  // Hard-to-reach AWCs and pre-positioning
  getReachabilitySummary: () => get('/reachability/summary'),
  getReachabilityValidation: () => get('/reachability/validation'),
  getPrepositionPlan: (params) => get(`/reachability/plan?${new URLSearchParams(params)}`),
  getHardToReachAwcs: (district, limit = 300) =>
    get(`/reachability/awcs?${new URLSearchParams({ district, limit })}`),

  // Storage fit and infrastructure funding priority
  getStorageFitSummary: () => get('/storage-fit/summary'),
  getFundingPriority: (params) => get(`/storage-fit/funding-priority?${new URLSearchParams(params)}`),

  // AWW location check
  getLocationSummary: () => get('/locations/summary'),
  getLocationQueue: (params) => get(`/locations/queue?${new URLSearchParams(params)}`),
  getLocationReports: () => get('/locations/reports'),
  reportLocation: (payload) => post('/locations/report', payload),

  // Weekly CDPO action brief
  getBriefProjects: () => get('/brief/projects'),
  getProjectBrief: (project) => get(`/brief/${encodeURIComponent(project)}`),

  // Data Manager
  getDataHealth: () => get('/data/health'),
  getDatasets: () => get('/data/datasets'),
  dataTemplateUrl: (dataset) => `${BASE}/data/template/${encodeURIComponent(dataset)}`,
  validateDataset: (dataset, file) => upload(`/data/validate/${encodeURIComponent(dataset)}`, file),
  commitDataset: (uploadId, mode, skipInvalidRows) =>
    post(`/data/commit/${uploadId}`, { mode, skip_invalid_rows: skipInvalidRows }),
  restoreDataset: (dataset, backup) => post('/data/restore', { dataset, backup }),

  // Worker login (OTP)
  setAuthToken: (token) => { authToken = token || null },
  requestOtp: (awcId) => post('/auth/request-otp', { awc_id: awcId }),
  verifyOtp: (awcId, code) => post('/auth/verify-otp', { awc_id: awcId, code }),
  logout: () => post('/auth/logout', {}),
  getWorkers: () => get('/auth/workers'),
  setWorker: (awcId, phone, name) => put('/auth/workers', { awc_id: awcId, phone, name: name || null }),

  // Anganwadi worker app, pilot centres and delivery handshake
  fieldPost: (path, body) => post(path, body),
  getFieldCentre: (awcId) => get(`/field/centre/${encodeURIComponent(awcId)}`),
  getPilot: () => get('/field/pilot'),
  setPilot: (awcIds) => put('/field/pilot', { awc_ids: awcIds }),
  getFieldIssues: (status = 'OPEN') => get(`/field/issues?status=${status}`),
  resolveFieldIssue: (id, resolution) => post(`/field/issues/${id}/resolve`, { resolution }),
  driverHandshake: (payload) => post('/field/handshake', payload),
  getThrPending: () => get('/thr/pending'),
  confirmThr: (payload) => post('/thr/confirm', payload),
  getMonthlyReport: (awcId, month) =>
    get(`/field/centre/${encodeURIComponent(awcId)}/monthly-report${month ? `?month=${month}` : ''}`),
  monthlyReportCsvUrl: (awcId, month) =>
    `${BASE}/field/centre/${encodeURIComponent(awcId)}/monthly-report.csv${month ? `?month=${month}` : ''}`,
  getRealAwcList: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''))
    ).toString()
    return get(`/real-data/awc${qs ? '?' + qs : ''}`)
  },
  getRealAwcDetail: (awcId) => get(`/real-data/awc/${encodeURIComponent(awcId)}`),
  getRealAwcGeojson: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''))
    ).toString()
    return get(`/real-data/awc/geojson${qs ? '?' + qs : ''}`)
  },
  getRealHierarchy: (params = {}) => {
    const qs = new URLSearchParams(
      Object.fromEntries(Object.entries(params).filter(([, v]) => v != null && v !== ''))
    ).toString()
    return get(`/real-data/hierarchy${qs ? '?' + qs : ''}`)
  },
  getRealAwcMaster: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString()
    return get(`/real-data/awc-master${qs ? '?' + qs : ''}`)
  },
  getRealSuppliers: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString()
    return get(`/real-data/suppliers${qs ? '?' + qs : ''}`)
  },
  getRealBskitInventory: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString()
    return get(`/real-data/inventory/bskit${qs ? '?' + qs : ''}`)
  },
  getRealBskitAnomalies: () => get('/real-data/inventory/bskit/anomalies'),
  getRealEggsInventory: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString()
    return get(`/real-data/inventory/eggs${qs ? '?' + qs : ''}`)
  },
  getRealEggsSummary: () => get('/real-data/inventory/eggs/summary'),
  ingestRawEggs: (payload) => post('/real-data/inventory/eggs/ingest-raw', payload),
  getRealUnifiedBskit: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString()
    return get(`/real-data/unified/bskit${qs ? '?' + qs : ''}`)
  },
  getRealUnifiedEggs: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString()
    return get(`/real-data/unified/eggs${qs ? '?' + qs : ''}`)
  },
  getRealTransitDelays: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString()
    return get(`/real-data/unified/transit-delays${qs ? '?' + qs : ''}`)
  },
  getRealAwcGeo: (params = {}) => {
    const qs = new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v))).toString()
    return get(`/real-data/unified/awc-geo${qs ? '?' + qs : ''}`)
  },
  getRealDataSchema: () => get('/real-data/schema'),
  refreshRealData: () => post('/real-data/refresh', {})
}
