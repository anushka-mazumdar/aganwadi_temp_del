import { useEffect, useState, useCallback } from 'react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer
} from 'recharts'
import { api } from '../services/api'
import {
  AlertTriangle, MapPin, ChevronDown, ChevronUp, Layers, ArrowRight
} from 'lucide-react'
import HierarchySelector from '../components/HierarchySelector'
import RealOperations from '../components/RealOperations'
import SupplySnapshot from '../components/SupplySnapshot'
import PageHeader from '../components/PageHeader'
import { PILOT_MODE, SHOW_DASHBOARD_OPERATIONS } from '../config/demo'

// ---------------------------------------------------------------------------
// ICDS Hierarchy View (Collapsible)
// ---------------------------------------------------------------------------
function IcdsHierarchyViewSection() {
  const [expanded, setExpanded] = useState(false) // COLLAPSED BY DEFAULT
  const [hierarchyFilter, setHierarchyFilter] = useState({
    state: 'Andhra Pradesh',
    district: '',
    icds_project: '',
    sector: '',
    anganwadi_id: '',
    role: 'state'
  })
  const [hierarchyData, setHierarchyData] = useState(null)
  const [kpis, setKpis] = useState(null)
  const [shipments, setShipments] = useState([])
  const [loading, setLoading] = useState(false)

  // Fetch full hierarchy tree once for drilldown labels
  useEffect(() => {
    api.getIcdsHierarchy()
      .then(res => setHierarchyData(res))
      .catch(err => console.error('Failed to load hierarchy data:', err))
  }, [])

  // Fetch level-filtered shipments & KPIs when expanded and filter changes
  const fetchFilteredData = useCallback(async () => {
    if (!expanded) return
    setLoading(true)
    try {
      const params = {}
      if (hierarchyFilter.district) params.district = hierarchyFilter.district
      if (hierarchyFilter.icds_project) params.icds_project = hierarchyFilter.icds_project
      if (hierarchyFilter.sector) params.sector = hierarchyFilter.sector
      if (hierarchyFilter.anganwadi_id) params.anganwadi_id = hierarchyFilter.anganwadi_id

      const res = await api.getIcdsShipments(params)
      setShipments(res.shipments || [])
      setKpis(res.kpis || null)
    } catch {
      setShipments([])
      setKpis(null)
    } finally {
      setLoading(false)
    }
  }, [expanded, hierarchyFilter])

  useEffect(() => {
    fetchFilteredData()
  }, [fetchFilteredData])

  // Current level determination
  const { district, icds_project, sector, anganwadi_id } = hierarchyFilter
  let currentLevel = 'State'
  let currentLevelName = 'Andhra Pradesh'

  if (anganwadi_id) {
    currentLevel = 'AWC'
    currentLevelName = anganwadi_id
  } else if (sector) {
    currentLevel = 'Sector'
    currentLevelName = sector
  } else if (icds_project) {
    currentLevel = 'ICDS Project'
    currentLevelName = icds_project
  } else if (district) {
    currentLevel = 'District'
    currentLevelName = district
  }

  // Calculate drilldown table rows dynamically based on hierarchy structure & filtered shipments
  const districtsList = hierarchyData?.districts || []
  const currentDistrictObj = districtsList.find(d => d.name.toLowerCase() === (district || '').toLowerCase())
  const projectsList = currentDistrictObj?.projects || []
  const currentProjectObj = projectsList.find(p => p.name.toLowerCase() === (icds_project || '').toLowerCase())
  const sectorsList = currentProjectObj?.sectors || []
  const currentSectorObj = sectorsList.find(s => s.name.toLowerCase() === (sector || '').toLowerCase())
  const awcsList = currentSectorObj?.awcs || []

  // Drilldown row click handlers
  const handleDrillDistrict = (dName) => {
    setHierarchyFilter(prev => ({ ...prev, district: dName, icds_project: '', sector: '', anganwadi_id: '' }))
  }
  const handleDrillProject = (pName) => {
    setHierarchyFilter(prev => ({ ...prev, icds_project: pName, sector: '', anganwadi_id: '' }))
  }
  const handleDrillSector = (sName) => {
    setHierarchyFilter(prev => ({ ...prev, sector: sName, anganwadi_id: '' }))
  }
  const handleDrillAwc = (aId) => {
    setHierarchyFilter(prev => ({ ...prev, anganwadi_id: aId }))
  }

  return (
    <div className="card" style={{ marginTop: 24, border: '1px solid #E5E7EB' }}>
      {/* Header — Collapsible toggle */}
      <div
        className="card-header"
        onClick={() => setExpanded(prev => !prev)}
        style={{ cursor: 'pointer', userSelect: 'none' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Layers size={18} color="#F5A800" />
          <div>
            <div className="card-title">
              ICDS Hierarchy View
              <span style={{ marginLeft: 8, fontSize: 10, fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: '#FEF3C7', color: '#92400E', verticalAlign: 'middle' }}>
                DEMO DATA
              </span>
            </div>
            <div className="card-subtitle">
              Drill down administrative levels: State → District → ICDS Project → Sector → Anganwadi Centre. Shipments shown are sample records, not real deliveries.
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{
            fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 12,
            background: expanded ? '#FEF3C7' : '#F3F4F6', color: expanded ? '#92400E' : '#6B7280'
          }}>
            {expanded ? 'Expanded' : 'Click to Expand'}
          </span>
          <button className="btn btn-outline" style={{ padding: 4, borderRadius: '50%' }}>
            {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
        </div>
      </div>

      {/* Expanded Content */}
      {expanded && (
        <div className="card-body">
          {/* Reusable Hierarchy Selector Component */}
          <HierarchySelector
            value={hierarchyFilter}
            onChange={setHierarchyFilter}
          />

          {/* Current Level Header Badge */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16,
            padding: '10px 16px', background: '#F8FAFC', borderRadius: 8, borderLeft: '4px solid #F5A800'
          }}>
            <span style={{ fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: 0.5, color: '#64748B' }}>
              Monitoring Scope ({currentLevel} Level):
            </span>
            <span style={{ fontSize: 14, fontWeight: 700, color: '#0F172A' }}>
              {currentLevelName}
            </span>
          </div>

          {/* Level-Aware KPIs */}
          <div className="kpi-grid" style={{ marginBottom: 20 }}>
            <div className="kpi-card yellow">
              <div className="kpi-label">Total Shipments</div>
              <div className="kpi-value">{loading ? '...' : kpis?.total_shipments ?? 0}</div>
              <div className="kpi-sub">In {currentLevelName}</div>
            </div>
            <div className="kpi-card success">
              <div className="kpi-label">On Time</div>
              <div className="kpi-value">{loading ? '...' : kpis?.on_time ?? 0}</div>
              <div className="kpi-sub">Meeting schedule</div>
            </div>
            <div className="kpi-card critical">
              <div className="kpi-label">Delayed</div>
              <div className="kpi-value">{loading ? '...' : kpis?.delayed ?? 0}</div>
              <div className="kpi-sub">ETA exceeded</div>
            </div>
            <div className="kpi-card primary">
              <div className="kpi-label">Delivered</div>
              <div className="kpi-value">{loading ? '...' : kpis?.delivered ?? 0}</div>
              <div className="kpi-sub">Successfully received</div>
            </div>
            <div className="kpi-card warning">
              <div className="kpi-label">High Delay Risk</div>
              <div className="kpi-value">{loading ? '...' : kpis?.high_delay_risk ?? 0}</div>
              <div className="kpi-sub">AI risk score &gt; 50%</div>
            </div>
          </div>

          {/* Drill-down Table */}
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: '#1E293B', marginBottom: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>
                {currentLevel === 'State' && 'Districts in Andhra Pradesh'}
                {currentLevel === 'District' && `ICDS Projects in ${district}`}
                {currentLevel === 'ICDS Project' && `Sectors in ${icds_project}`}
                {currentLevel === 'Sector' && `Anganwadi Centres in ${sector}`}
                {currentLevel === 'AWC' && `Shipment History for ${anganwadi_id}`}
              </span>
              <span style={{ fontSize: 11, color: '#64748B', fontWeight: 500 }}>
                {currentLevel !== 'AWC' ? 'Click row to drill down' : ''}
              </span>
            </div>

            <div style={{ overflowX: 'auto' }}>
              {/* STATE LEVEL: Show Districts */}
              {currentLevel === 'State' && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>District</th>
                      <th>Total Projects</th>
                      <th>Matching Shipments</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {districtsList.map((d, i) => {
                      const count = shipments.filter(s => s.district.toLowerCase() === d.name.toLowerCase()).length
                      return (
                        <tr key={i} onClick={() => handleDrillDistrict(d.name)} style={{ cursor: 'pointer' }}>
                          <td style={{ fontWeight: 600 }}><MapPin size={12} style={{ marginRight: 5, color: '#F5A800' }} />{d.name}</td>
                          <td>{d.projects?.length || 0} Projects</td>
                          <td>{count} shipment{count !== 1 ? 's' : ''}</td>
                          <td>
                            <button className="btn btn-outline" style={{ padding: '2px 8px', fontSize: 11 }}>
                              View Projects <ArrowRight size={10} style={{ marginLeft: 4 }} />
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}

              {/* DISTRICT LEVEL: Show Projects */}
              {currentLevel === 'District' && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>ICDS Project</th>
                      <th>District</th>
                      <th>Sectors Count</th>
                      <th>Matching Shipments</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {projectsList.map((p, i) => {
                      const count = shipments.filter(s => s.icds_project.toLowerCase() === p.name.toLowerCase()).length
                      return (
                        <tr key={i} onClick={() => handleDrillProject(p.name)} style={{ cursor: 'pointer' }}>
                          <td style={{ fontWeight: 600 }}>{p.name}</td>
                          <td>{district}</td>
                          <td>{p.sectors?.length || 0} Sectors</td>
                          <td>{count} shipment{count !== 1 ? 's' : ''}</td>
                          <td>
                            <button className="btn btn-outline" style={{ padding: '2px 8px', fontSize: 11 }}>
                              View Sectors <ArrowRight size={10} style={{ marginLeft: 4 }} />
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}

              {/* PROJECT LEVEL: Show Sectors */}
              {currentLevel === 'ICDS Project' && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Sector Name</th>
                      <th>ICDS Project</th>
                      <th>AWCs Count</th>
                      <th>Matching Shipments</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectorsList.map((sec, i) => {
                      const count = shipments.filter(s => s.sector.toLowerCase() === sec.name.toLowerCase()).length
                      return (
                        <tr key={i} onClick={() => handleDrillSector(sec.name)} style={{ cursor: 'pointer' }}>
                          <td style={{ fontWeight: 600 }}>{sec.name}</td>
                          <td>{icds_project}</td>
                          <td>{sec.awcs?.length || 0} AWCs</td>
                          <td>{count} shipment{count !== 1 ? 's' : ''}</td>
                          <td>
                            <button className="btn btn-outline" style={{ padding: '2px 8px', fontSize: 11 }}>
                              View AWCs <ArrowRight size={10} style={{ marginLeft: 4 }} />
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}

              {/* SECTOR LEVEL: Show AWCs */}
              {currentLevel === 'Sector' && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>AWC Code</th>
                      <th>AWC Name</th>
                      <th>Sector</th>
                      <th>Matching Shipments</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {awcsList.map((awc, i) => {
                      const count = shipments.filter(s => s.anganwadi_id.toLowerCase() === awc.id.toLowerCase()).length
                      return (
                        <tr key={i} onClick={() => handleDrillAwc(awc.id)} style={{ cursor: 'pointer' }}>
                          <td style={{ fontWeight: 600, fontFamily: 'monospace', fontSize: 12 }}>{awc.id}</td>
                          <td>{awc.name}</td>
                          <td>{sector}</td>
                          <td>{count} shipment{count !== 1 ? 's' : ''}</td>
                          <td>
                            <button className="btn btn-outline" style={{ padding: '2px 8px', fontSize: 11 }}>
                              View AWC Details <ArrowRight size={10} style={{ marginLeft: 4 }} />
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}

              {/* AWC LEVEL: Show Shipments for AWC */}
              {currentLevel === 'AWC' && (
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Shipment ID</th>
                      <th>Commodity</th>
                      <th>Quantity</th>
                      <th>Stage</th>
                      <th>Status</th>
                      <th>Delay Risk / Lateness</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shipments.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: 20, color: '#9CA3AF' }}>
                          No shipments for this AWC.
                        </td>
                      </tr>
                    ) : shipments.map((s, i) => (
                      <tr key={i}>
                        <td style={{ fontWeight: 600, fontFamily: 'monospace', fontSize: 12 }}>{s.shipment_id}</td>
                        <td>{s.commodity}</td>
                        <td>{s.quantity} {s.unit}</td>
                        <td style={{ fontSize: 12 }}>{s.current_stage}</td>
                        <td>
                          <span style={{
                            display: 'inline-block', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10,
                            background: s.status === 'On Time' ? '#D1FAE5' : s.status === 'Delayed' ? '#FEE2E2' : '#DBEAFE',
                            color: s.status === 'On Time' ? '#065F46' : s.status === 'Delayed' ? '#7F1D1D' : '#1E3A5F'
                          }}>
                            {s.status}
                          </span>
                        </td>
                        <td>{s.status === 'Delayed'
                          ? (s.hours_late == null ? 'Late' : s.hours_late < 48 ? `${Math.round(s.hours_late)} h late` : `${Math.round(s.hours_late / 24)} days late`)
                          : s.status === 'Delivered' ? '—' : `${(s.delay_risk * 100).toFixed(0)}% (${s.delay_risk_level})`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main Dashboard Page Component
// ---------------------------------------------------------------------------
const num = (v) => (v == null ? '--' : Number(v).toLocaleString('en-IN'))

export default function Dashboard() {
  const [realStats, setRealStats] = useState(null)
  const [ops, setOps] = useState(null)
  const [balamrutham, setBalamrutham] = useState(null)
  const [milk, setMilk] = useState(null)
  const [poshan, setPoshan] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState([])

  // Fetches all dashboard data; state is only updated once the requests settle.
  const fetchDashboard = useCallback(() => {
    const requests = {
      'AP network statistics': api.getRealStats(),
      'Operations overview': api.getRealOperations(),
      'Balamrutham supply (CAG)': api.getCagBalamrutham(),
      'Milk supply (CAG)': api.getCagMilk(),
      'Nutrition outcomes (Poshan Tracker)': api.getPoshanAp(),
    }
    const names = Object.keys(requests)

    Promise.allSettled(Object.values(requests)).then(results => {
      const [rs, op, bal, mk, po] = results.map(r => (r.status === 'fulfilled' ? r.value : null))
      setRealStats(rs)
      setOps(op)
      setBalamrutham(bal)
      setMilk(mk)
      setPoshan(po)

      results.forEach((r, i) => r.status === 'rejected' && console.error(`Failed to load ${names[i]}:`, r.reason))
      setFailed(names.filter((_, i) => results[i].status === 'rejected'))
    }).finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    fetchDashboard()
  }, [fetchDashboard])

  const retry = () => {
    setLoading(true)
    fetchDashboard()
  }

  if (loading) {
    return (
      <div className="empty-state">
        <div className="loading-spinner" style={{ width: 32, height: 32, margin: '0 auto' }} />
        <p style={{ marginTop: 16 }}>Loading dashboard data...</p>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="Mission Control Dashboard"
        subtitle="Monitoring for the Anganwadi last-mile supply chain across Andhra Pradesh, built on the department's AWC master, supplier file and BS Kit and egg inventory logs"
        tag="MISSION CONTROL"
      />

      {failed.length > 0 && (
        <div role="alert" style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap',
          marginBottom: 20, padding: '12px 16px', borderRadius: 10,
          background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13
        }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} />
            {failed.length === 5
              ? 'Could not reach the server. Dashboard data is unavailable.'
              : `Some data could not be loaded: ${failed.join(', ')}.`}
          </span>
          <button className="btn btn-outline" onClick={retry} style={{ padding: '4px 12px', fontSize: 12 }}>
            Retry
          </button>
        </div>
      )}

      <SupplySnapshot />

      {/* ────────────────────────────────────────────────────────── */}
      {/* Real Data: AP Anganwadi Network                            */}
      {/* ────────────────────────────────────────────────────────── */}
      <div className="card" style={{
        marginBottom: 28,
        border: '2px solid #0284C7',
        borderRadius: 14,
        background: 'linear-gradient(180deg, #F0F9FF 0%, #FFFFFF 100%)',
        boxShadow: '0 4px 12px rgba(2, 132, 199, 0.08)',
        padding: 22
      }}>
        {/* Header Row */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18, flexWrap: 'wrap', gap: 10 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Layers size={22} color="#0284C7" />
              <h2 style={{ fontSize: 20, fontWeight: 800, color: '#0369A1', margin: 0 }}>
                AP Anganwadi Network
              </h2>
            </div>
            <p style={{ margin: '4px 0 0', color: '#64748B', fontSize: 13 }}>
              Every Anganwadi centre in the department's AWC master, with the BS Kit delivery records
            </p>
          </div>
          <span style={{
            background: '#0284C7',
            color: '#FFFFFF',
            fontSize: 12,
            fontWeight: 700,
            padding: '5px 14px',
            borderRadius: 9999,
            letterSpacing: 0.5,
            boxShadow: '0 2px 4px rgba(2, 132, 199, 0.2)'
          }}>
            Source: AP WD&CW
          </span>
        </div>

        {/* Real KPI Row */}
        {realStats ? (
          <>
            <div className="kpi-grid" style={{ marginBottom: 20 }}>
              <div className="kpi-card" style={{ background: '#FFFFFF', borderLeft: '4px solid #0284C7' }}>
                <div className="kpi-label">Total AWCs</div>
                <div className="kpi-value" style={{ color: '#0284C7' }}>
                  {num(realStats.total_awcs)}
                </div>
                <div className="kpi-sub">Across {num(realStats.total_projects)} ICDS projects</div>
              </div>
              <div className="kpi-card" style={{ background: '#FFFFFF', borderLeft: '4px solid #16A34A' }}>
                <div className="kpi-label">Total Beneficiaries</div>
                <div className="kpi-value" style={{ color: '#16A34A' }}>
                  {realStats.total_beneficiaries == null ? '--' : `${(realStats.total_beneficiaries / 1000000).toFixed(2)}M`}
                </div>
                <div className="kpi-sub">{realStats.total_beneficiaries == null ? 'No department data yet' : 'Pregnant, Lactating & Children'}</div>
              </div>
              <div className="kpi-card" style={{ background: '#FFFFFF', borderLeft: '4px solid #7C3AED' }}>
                <div className="kpi-label">Administrative Districts</div>
                <div className="kpi-value" style={{ color: '#7C3AED' }}>
                  {num(realStats.total_districts)}
                </div>
                <div className="kpi-sub">As named in the AWC master</div>
              </div>
            </div>

            {/* Charts Row */}
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 16, marginBottom: 12 }}>
              {/* Bar Chart: AWCs by District (28) */}
              <div style={{ background: '#FFFFFF', borderRadius: 10, padding: 16, border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#1E293B', marginBottom: 4 }}>
                  Anganwadi Centers by District
                </div>
                <div style={{ fontSize: 11, color: '#64748B', marginBottom: 12 }}>
                  From the department's AWC master
                </div>
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={realStats.counts_by_district || []} margin={{ top: 10, right: 10, left: -20, bottom: 50 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                    <XAxis
                      dataKey="district"
                      angle={-45}
                      textAnchor="end"
                      interval={0}
                      height={60}
                      tick={{ fontSize: 9, fill: '#64748B' }}
                    />
                    <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip
                      formatter={(val, name, props) => [`${val.toLocaleString()} AWCs${props.payload.beneficiaries ? ` (${props.payload.beneficiaries.toLocaleString()} beneficiaries)` : ''}`, 'Network Count']}
                      contentStyle={{ background: '#0F172A', color: '#fff', borderRadius: 8, fontSize: 12 }}
                    />
                    <Bar dataKey="count" fill="#0284C7" radius={[4, 4, 0, 0]} name="AWCs" />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Delivery Status Counts */}
              <div style={{ background: '#FFFFFF', borderRadius: 10, padding: 16, border: '1px solid #E2E8F0' }}>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#1E293B', marginBottom: 4 }}>
                  BS Kit Delivery Status
                </div>
                <div style={{ fontSize: 11, color: '#64748B', marginBottom: 16 }}>
                  All BS Kit deliveries in the inventory log (per AWC and month)
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {Object.entries(realStats.bskit_delivery_status_counts || {}).map(([st, cnt]) => {
                    const cfg = {
                      DELIVERED: { color: '#16A34A', bg: '#DCFCE7', label: 'Delivered (Equal Qty)' },
                      UNCONFIRMED: { color: '#2563EB', bg: '#DBEAFE', label: 'Unconfirmed In-Transit' },
                      NO_INDENT: { color: '#64748B', bg: '#F1F5F9', label: 'No Indent / Idle' },
                      RECEIPT_ZERO_QTY: { color: '#DC2626', bg: '#FEE2E2', label: 'Zero Qty Receipt (Anomaly)' },
                      SHORT_RECEIPT: { color: '#EA580C', bg: '#FFEDD5', label: 'Short Receipt' }
                    }[st] || { color: '#475569', bg: '#F1F5F9', label: st }

                    return (
                      <div key={st} style={{
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center',
                        padding: '10px 12px', borderRadius: 8, background: cfg.bg
                      }} daylight-bg={cfg.bg}>
                        <span style={{ fontSize: 12, fontWeight: 700, color: cfg.color }}>{cfg.label}</span>
                        <span style={{ fontSize: 15, fontWeight: 800, color: cfg.color }}>{Number(cnt).toLocaleString('en-IN')}</span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </div>
          </>
        ) : (
          <div style={{ padding: 20, textAlign: 'center', color: '#64748B' }}>
            AP network statistics are unavailable right now.
          </div>
        )}
      </div>

      {SHOW_DASHBOARD_OPERATIONS && (
        <>
          <RealOperations ops={ops} balamrutham={balamrutham} milk={milk} poshan={poshan} />
          {!PILOT_MODE && <IcdsHierarchyViewSection />}
        </>
      )}
    </div>
  )
}
