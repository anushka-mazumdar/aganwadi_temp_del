import { useEffect, useState } from 'react'
import { AlertTriangle, ArrowRightLeft, Package, Users } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

const fmt = (v) => (v == null ? '--' : Number(v).toLocaleString('en-IN'))
const MAX_ROWS = 300

function Pct({ v }) {
  if (v == null) return <span style={{ color: '#9CA3AF' }}>--</span>
  const color = v < 70 ? '#B91C1C' : v < 85 ? '#C2410C' : v < 95 ? '#A16207' : '#15803D'
  return <span style={{ color, fontWeight: 600 }}>{v}%</span>
}

export default function SupplyOptimization() {
  const [districts, setDistricts] = useState([])
  const [district, setDistrict] = useState('')
  const [commodity, setCommodity] = useState('')
  const [priority, setPriority] = useState('')
  const [result, setResult] = useState({ key: null })
  const key = JSON.stringify({ district, commodity, priority })
  const loading = result.key !== key
  const { plan = null, summary = null, error = '' } = result

  useEffect(() => {
    api.getRouteDistricts().then(d => setDistricts((d || []).map(x => x.district))).catch(() => {})
  }, [])

  useEffect(() => {
    let live = true
    const p = JSON.parse(key)
    const area = { district: p.district, commodity: p.commodity }
    Promise.all([api.getOptimizationPlan({ ...area, priority: p.priority, limit: 5000 }), api.getOptimizationSummary(area)])
      .then(([pl, s]) => live && setResult({ key, plan: pl, summary: s, error: '' }))
      .catch(e => live && setResult(r => ({ ...r, key, error: e.message || 'Could not load the supplier review.' })))
    return () => { live = false }
  }, [key])

  const rows = plan?.rows || []
  const flagBelow = summary?.flag_below_pct ?? 85
  const minGain = summary?.min_gain_points ?? 10

  return (
    <div>
      <PageHeader
        title="Supply Optimization"
        subtitle="Sectors whose supplier delivered too little of the indent, and a better-performing supplier nearby where one exists, from the department's inventory logs"
        tag="SUPPLIER REVIEW"
      />

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, alignItems: 'end' }}>
          <div className="form-group">
            <label className="form-label">District</label>
            <select className="form-control" value={district} onChange={e => setDistrict(e.target.value)}>
              <option value="">All districts</option>
              {districts.map(d => <option key={d}>{d}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Commodity</label>
            <select className="form-control" value={commodity} onChange={e => setCommodity(e.target.value)}>
              <option value="">Eggs and BS kits</option>
              <option>Eggs</option>
              <option>BS Kit</option>
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Priority</label>
            <select className="form-control" value={priority} onChange={e => setPriority(e.target.value)}>
              <option value="">Critical and High</option>
              <option>Critical</option>
              <option>High</option>
            </select>
          </div>
        </div>
      </div>

      <div className="result-box" style={{ marginBottom: 16, fontSize: 13 }}>
        <strong>How this is worked out.</strong> For each sector, the share of its indent that its current supplier got
        confirmed at the AWCs over {summary?.months?.join(', ') || 'the months in the logs'}. Sectors below {flagBelow}% are
        listed (below 70% Critical, otherwise High). An alternative is suggested only if a supplier of the same commodity
        does at least {minGain} points better and already serves 3 or more sectors in the same project, or failing that the
        same district. Expected gain = next month&apos;s forecast indent x the difference in share received. Capacity and
        contract terms of the alternative are not in the data and must be checked before any change.
      </div>

      {error && <div className="result-box error-box" style={{ marginBottom: 16 }}>{error}</div>}

      {loading && !summary ? (
        <div className="empty-state"><span className="loading-spinner" /></div>
      ) : (
        <>
          <div className="kpi-grid" style={{ marginBottom: 24 }}>
            <div className="kpi-card warning">
              <div className="kpi-icon yellow"><AlertTriangle size={18} /></div>
              <div className="kpi-label">Sectors flagged</div>
              <div className="kpi-value">{fmt(summary?.sectors_flagged)}</div>
              <div className="kpi-sub">Below {flagBelow}% of indent received</div>
            </div>
            <div className="kpi-card critical">
              <div className="kpi-icon red"><AlertTriangle size={18} /></div>
              <div className="kpi-label">Critical</div>
              <div className="kpi-value">{fmt(summary?.critical)}</div>
              <div className="kpi-sub">Below 70% received</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-icon blue"><ArrowRightLeft size={18} /></div>
              <div className="kpi-label">With a better supplier nearby</div>
              <div className="kpi-value">{fmt(summary?.with_alternative)}</div>
              <div className="kpi-sub">Others: follow up with the current supplier</div>
            </div>
            {(summary?.expected_gain || []).map(g => (
              <div className="kpi-card success" key={g.commodity}>
                <div className="kpi-icon green"><Package size={18} /></div>
                <div className="kpi-label">Expected gain · {g.commodity}</div>
                <div className="kpi-value">{fmt(g.expected_gain)}</div>
                <div className="kpi-sub">{g.unit} more received in {summary.next_month} · {fmt(g.sectors)} sectors flagged</div>
              </div>
            ))}
          </div>

          {summary?.suppliers?.length > 0 && (
            <div className="card" style={{ marginBottom: 20 }}>
              <div className="card-header">
                <div>
                  <div className="card-title">Suppliers flagged most often</div>
                  <div className="card-subtitle">Number of their sectors below {flagBelow}% and the average share received there</div>
                </div>
                <Users size={18} color="#6B7280" />
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table className="data-table">
                  <thead><tr><th>Supplier</th><th>Sectors flagged</th><th>Average received</th></tr></thead>
                  <tbody>
                    {summary.suppliers.map(s => (
                      <tr key={s.supplier_id}>
                        <td><div style={{ fontWeight: 600 }}>{s.supplier}</div><div style={{ fontSize: 11, color: '#6B7280' }}>{s.supplier_id}</div></td>
                        <td>{fmt(s.sectors_flagged)}</td>
                        <td><Pct v={s.avg_fulfilment_pct} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">Review list</div>
                <div className="card-subtitle">
                  Largest expected gain first
                  {rows.length > MAX_ROWS ? ` · showing the first ${MAX_ROWS} of ${fmt(plan.total)}` : ` · ${fmt(rows.length)} sectors`}
                  {loading ? ' · updating' : ''}
                </div>
              </div>
            </div>
            <div style={{ overflowX: 'auto', maxHeight: 560, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Sector</th><th>Commodity</th><th>Current supplier</th><th>Received to date</th>
                    <th>Suggested supplier</th><th>Forecast next month</th><th>Expected gain</th><th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={8} style={{ textAlign: 'center', padding: 24, color: '#6B7280' }}>
                      No sector here is below {flagBelow}% of its indent received
                    </td></tr>
                  ) : rows.slice(0, MAX_ROWS).map(r => (
                    <tr key={`${r.sector_id}-${r.commodity}`}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#111827' }}>{r.sector}</div>
                        <div style={{ fontSize: 11, color: '#6B7280' }}>{r.project} · {r.district}</div>
                      </td>
                      <td>{r.commodity}</td>
                      <td>
                        <div style={{ fontSize: 12 }}>{r.current_supplier}</div>
                        <span className={`badge badge-${r.priority.toLowerCase()}`}>{r.priority}</span>
                      </td>
                      <td>
                        <Pct v={r.current_fulfilment_pct} />
                        <div style={{ fontSize: 11, color: '#6B7280' }}>{fmt(r.received_to_date)} of {fmt(r.indent_to_date)} {r.unit}</div>
                      </td>
                      <td>
                        {r.suggested_supplier_id ? (
                          <>
                            <div style={{ fontSize: 12 }}>{r.suggested_supplier}</div>
                            <div style={{ fontSize: 11, color: '#6B7280' }}>
                              <Pct v={r.suggested_fulfilment_pct} /> · {fmt(r.suggested_sectors_served)} sectors in the {r.suggested_scope}
                            </div>
                          </>
                        ) : <span style={{ fontSize: 12, color: '#9CA3AF' }}>None better nearby</span>}
                      </td>
                      <td>{fmt(r.forecast_next_month)} {r.unit}</td>
                      <td style={{ fontWeight: 600, color: r.expected_gain ? '#15803D' : '#9CA3AF' }}>{r.expected_gain ? `+${fmt(r.expected_gain)}` : '--'}</td>
                      <td style={{ fontSize: 12 }}>{r.action}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
