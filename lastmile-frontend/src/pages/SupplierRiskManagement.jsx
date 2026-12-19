import { useEffect, useMemo, useState } from 'react'
import { Users, CheckCircle, Clock, AlertTriangle, X } from 'lucide-react'
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

const fmt = (v) => (v == null ? '--' : Number(v).toLocaleString('en-IN'))
const pct = (v) => (v == null ? '--' : `${v}%`)
const LEVEL_CLASS = { Critical: 'badge-critical', High: 'badge-high', Medium: 'badge-medium', Low: 'badge-low' }
const LEVEL_ORDER = { Critical: 0, High: 1, Medium: 2, Low: 3 }

const COLUMNS = [
  { key: 'supplier_name', label: 'Supplier' },
  { key: 'risk_score', label: 'Risk' },
  { key: 'delivery_accuracy', label: 'Received in full' },
  { key: 'quantity_variance', label: 'Quantity variance' },
  { key: 'on_time_rate', label: 'On time' },
  { key: 'unconfirmed_rate', label: 'Unconfirmed' },
  { key: 'total_deliveries', label: 'Dispatches' },
  { key: 'main_district', label: 'Main district' },
  { key: 'supply_types', label: 'Supplies' },
]

function LevelBadge({ level }) {
  return <span className={`badge ${LEVEL_CLASS[level] || 'badge-low'}`}>{level}</span>
}

function SupplierDetail({ id, onClose }) {
  const [state, setState] = useState({ id: null })
  const loading = state.id !== id
  const { data = null, error = '' } = state

  useEffect(() => {
    let live = true
    api.getSupplierAnalysis(id)
      .then(d => live && setState({ id, data: d, error: '' }))
      .catch(e => live && setState({ id, data: null, error: e.message || 'Could not load this supplier.' }))
    return () => { live = false }
  }, [id])

  return (
    <div className="card" style={{ marginBottom: 20, borderLeft: '4px solid #2563EB' }}>
      <div className="card-header">
        <div>
          <div className="card-title">{data?.supplier_name || id}</div>
          <div className="card-subtitle">
            {id}{data ? ` · ${data.supply_types.join(', ')} · ${data.districts_covered} district${data.districts_covered === 1 ? '' : 's'}` : ''}
          </div>
        </div>
        <button className="btn btn-outline" style={{ padding: '6px 10px' }} onClick={onClose} aria-label="Close">
          <X size={14} />
        </button>
      </div>
      <div className="card-body">
        {loading ? (
          <div className="empty-state"><span className="loading-spinner" /></div>
        ) : error ? (
          <div className="result-box error-box">{error}</div>
        ) : (
          <>
            <div className="kpi-grid" style={{ marginBottom: 20 }}>
              <div className="kpi-card">
                <div className="kpi-label">Risk</div>
                <div className="kpi-value"><LevelBadge level={data.risk_level} /></div>
                <div className="kpi-sub">Score {data.risk_score} of 1</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Received in full</div>
                <div className="kpi-value">{pct(data.delivery_accuracy)}</div>
                <div className="kpi-sub">{fmt(data.short_deliveries)} short of {fmt(data.total_deliveries)} dispatches</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Quantity variance</div>
                <div className="kpi-value">{pct(data.quantity_variance)}</div>
                <div className="kpi-sub">Received vs dispatched</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">On time</div>
                <div className="kpi-value">{pct(data.on_time_rate)}</div>
                <div className="kpi-sub">
                  {data.median_days_to_receipt != null ? `Median ${data.median_days_to_receipt} days to receipt` : 'No receipts yet'}
                </div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">No receipt recorded</div>
                <div className="kpi-value">{fmt(data.unconfirmed)}</div>
                <div className="kpi-sub">{pct(data.unconfirmed_rate)} of dispatches</div>
              </div>
            </div>

            {data.improvement_recommendations.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <div style={{ fontWeight: 600, marginBottom: 6 }}>What to follow up</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#374151' }}>
                  {data.improvement_recommendations.map(r => <li key={r} style={{ marginBottom: 4 }}>{r}</li>)}
                </ul>
              </div>
            )}

            <div className="grid-2">
              <div>
                <div style={{ fontWeight: 600, marginBottom: 6 }}>By district</div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr><th>District</th><th>Dispatches</th><th>In full</th><th>Variance</th><th>On time</th><th>Unconfirmed</th></tr>
                    </thead>
                    <tbody>
                      {data.by_district.length === 0 ? (
                        <tr><td colSpan={6} style={{ textAlign: 'center', color: '#6B7280' }}>No district on record</td></tr>
                      ) : data.by_district.map(d => (
                        <tr key={d.district}>
                          <td>{d.district}</td>
                          <td>{fmt(d.total_deliveries)}</td>
                          <td>{pct(d.delivery_accuracy)}</td>
                          <td>{pct(d.quantity_variance)}</td>
                          <td>{pct(d.on_time_rate)}</td>
                          <td>{fmt(d.unconfirmed)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <div>
                <div style={{ fontWeight: 600, marginBottom: 6 }}>Latest 10 dispatches</div>
                <div style={{ overflowX: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr><th>Dispatched</th><th>AWC</th><th>Item</th><th>Sent</th><th>Received</th><th>On time</th></tr>
                    </thead>
                    <tbody>
                      {data.recent_deliveries.map(r => (
                        <tr key={r.movement_id}>
                          <td>{r.delivery_date}</td>
                          <td>
                            <div>{r.awc_id}</div>
                            <div style={{ fontSize: 11, color: '#6B7280' }}>{r.district}</div>
                          </td>
                          <td>{r.supply_type}</td>
                          <td>{fmt(r.dispatched)}</td>
                          <td style={{ color: r.variance_pct < 0 ? '#B91C1C' : undefined }}>
                            {r.received == null ? <span style={{ color: '#9CA3AF' }}>Not confirmed</span> : fmt(r.received)}
                            {r.variance_pct != null && r.variance_pct !== 0 ? ` (${r.variance_pct}%)` : ''}
                          </td>
                          <td>{r.received == null ? '--' : r.on_time ? 'Yes' : 'No'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

export default function SupplierRiskManagement() {
  const [state, setState] = useState({ loading: true })
  const [sort, setSort] = useState({ key: 'risk_score', dir: 'desc' })
  const [levelFilter, setLevelFilter] = useState('')
  const [selected, setSelected] = useState(null)

  useEffect(() => {
    let live = true
    Promise.all([api.getSupplierRiskData(), api.getSupplierAlerts(), api.getSupplierPerformance(), api.getSupplierTrends()])
      .then(([suppliers, alerts, perf, trends]) => live && setState({ loading: false, suppliers, alerts, perf, trends }))
      .catch(e => live && setState({ loading: false, error: e.message || 'Could not load supplier data.' }))
    return () => { live = false }
  }, [])

  const { loading, error, suppliers = [], alerts = [], perf = null, trends = [] } = state

  const rows = useMemo(() => {
    const list = levelFilter ? suppliers.filter(s => s.risk_level === levelFilter) : suppliers
    const val = (s) => {
      const v = s[sort.key]
      if (sort.key === 'supply_types') return v.join(', ')
      if (sort.key === 'risk_score') return s.risk_score
      return v
    }
    return [...list].sort((a, b) => {
      const x = val(a), y = val(b)
      const c = typeof x === 'string' ? String(x).localeCompare(String(y)) : (x ?? -1) - (y ?? -1)
      return sort.dir === 'asc' ? c : -c
    })
  }, [suppliers, sort, levelFilter])

  const toggleSort = (key) => setSort(s => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))
  const counts = useMemo(() => {
    const c = { Critical: 0, High: 0, Medium: 0, Low: 0 }
    for (const s of suppliers) c[s.risk_level] = (c[s.risk_level] || 0) + 1
    return c
  }, [suppliers])

  return (
    <div>
      <PageHeader
        title="Supplier Risk"
        subtitle="Every egg and BS-kit supplier scored on what the Anganwadi centres confirmed receiving, from the department's dispatch records"
        tag="SUPPLIERS"
      />

      {error && <div className="result-box error-box" style={{ marginBottom: 16 }}>{error}</div>}

      {loading ? (
        <div className="empty-state"><span className="loading-spinner" /></div>
      ) : !error && suppliers.length === 0 ? (
        <div className="card"><div className="card-body empty-state">No department dispatch records yet.</div></div>
      ) : !error && (
        <>
          <div className="kpi-grid" style={{ marginBottom: 24 }}>
            <div className="kpi-card">
              <div className="kpi-icon blue"><Users size={18} /></div>
              <div className="kpi-label">Suppliers</div>
              <div className="kpi-value">{fmt(perf?.total_suppliers)}</div>
              <div className="kpi-sub">In the egg and BS-kit dispatch records</div>
            </div>
            <div className={`kpi-card ${perf?.avg_delivery_accuracy < 85 ? 'warning' : 'success'}`}>
              <div className="kpi-icon green"><CheckCircle size={18} /></div>
              <div className="kpi-label">Received in full (average)</div>
              <div className="kpi-value">{pct(perf?.avg_delivery_accuracy)}</div>
              <div className="kpi-sub">Share of dispatches the AWC confirmed in full</div>
            </div>
            <div className={`kpi-card ${perf?.avg_on_time_rate < 70 ? 'warning' : 'success'}`}>
              <div className="kpi-icon yellow"><Clock size={18} /></div>
              <div className="kpi-label">On time (average)</div>
              <div className="kpi-value">{pct(perf?.avg_on_time_rate)}</div>
              <div className="kpi-sub">Received within 72 hours of dispatch</div>
            </div>
            <div className={`kpi-card ${perf?.high_risk_count ? 'critical' : 'success'}`}>
              <div className="kpi-icon red"><AlertTriangle size={18} /></div>
              <div className="kpi-label">High or critical risk</div>
              <div className="kpi-value">{fmt(perf?.high_risk_count)}</div>
              <div className="kpi-sub">{counts.Critical} critical · {counts.High} high</div>
            </div>
          </div>

          <div className="result-box" style={{ marginBottom: 20, fontSize: 13, lineHeight: 1.6 }}>
            <strong>How suppliers are scored.</strong> Received in full = share of dispatches where the AWC confirmed at least
            the dispatched quantity. Quantity variance = (received - dispatched) / dispatched. On time = received within 72 hours
            of dispatch; this window is an assumption until the department confirms its delivery norm. The risk score (0 to 1)
            weights the gap to 95% received in full at 40%, the quantity shortfall (25% short counts as the full gap) at 35%, and
            the gap to 90% on time at 25%. Critical above 0.6, High above 0.4, Medium above 0.2.
          </div>

          {selected && <SupplierDetail id={selected} onClose={() => setSelected(null)} />}

          <div className="grid-2" style={{ marginBottom: 20 }}>
            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">By dispatch month</div>
                  <div className="card-subtitle">All suppliers together · %</div>
                </div>
              </div>
              <div className="card-body">
                {trends.length === 0 ? (
                  <div className="empty-state">No monthly records</div>
                ) : (
                  <ResponsiveContainer width="100%" height={260}>
                    <LineChart data={trends}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} unit="%" width={44} />
                      <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={v => (v == null ? '--' : `${v}%`)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Line type="monotone" dataKey="avg_accuracy" name="Received in full" stroke="#16A34A" strokeWidth={2} dot />
                      <Line type="monotone" dataKey="quantity_compliance" name="Quantity received" stroke="#2563EB" strokeWidth={2} dot />
                      <Line type="monotone" dataKey="on_time" name="On time" stroke="#D97706" strokeWidth={2} dot />
                    </LineChart>
                  </ResponsiveContainer>
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">Alerts</div>
                  <div className="card-subtitle">Each high or critical supplier and its biggest problem</div>
                </div>
              </div>
              <div style={{ maxHeight: 290, overflowY: 'auto' }}>
                {alerts.length === 0 ? (
                  <div className="empty-state">No high or critical suppliers</div>
                ) : alerts.map(a => (
                  <div key={a.supplier_id} onClick={() => setSelected(a.supplier_id)}
                    style={{ padding: '10px 16px', borderBottom: '1px solid #F3F4F6', cursor: 'pointer' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
                      <div style={{ fontWeight: 600, fontSize: 13 }}>{a.supplier_name}</div>
                      <LevelBadge level={a.severity} />
                    </div>
                    <div style={{ fontSize: 12, color: '#374151', marginTop: 2 }}>
                      <strong>{a.alert_type}:</strong> {a.description}
                    </div>
                    <div style={{ fontSize: 11, color: '#6B7280', marginTop: 2 }}>
                      {a.district || 'District not recorded'} · {a.supply_type}
                      {a.created_date ? ` · last issue ${a.created_date}` : ''}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">All suppliers</div>
                <div className="card-subtitle">Click a column to sort · click a supplier for details</div>
              </div>
              <select className="form-control" style={{ width: 160 }} value={levelFilter} onChange={e => setLevelFilter(e.target.value)}>
                <option value="">All risk levels</option>
                {Object.keys(LEVEL_ORDER).map(l => <option key={l} value={l}>{l} ({counts[l] || 0})</option>)}
              </select>
            </div>
            <div style={{ overflowX: 'auto', maxHeight: 520, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    {COLUMNS.map(c => (
                      <th key={c.key} onClick={() => toggleSort(c.key)} style={{ cursor: 'pointer', whiteSpace: 'nowrap' }}>
                        {c.label}{sort.key === c.key ? (sort.dir === 'desc' ? ' ↓' : ' ↑') : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={COLUMNS.length} style={{ textAlign: 'center', padding: 24, color: '#6B7280' }}>No suppliers at this level</td></tr>
                  ) : rows.map(s => (
                    <tr key={s.supplier_id} onClick={() => setSelected(s.supplier_id)}
                      style={{ cursor: 'pointer', background: selected === s.supplier_id ? '#EFF6FF' : undefined }}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#111827' }}>{s.supplier_name}</div>
                        <div style={{ fontSize: 11, color: '#6B7280' }}>{s.supplier_id}</div>
                      </td>
                      <td><LevelBadge level={s.risk_level} /> <span style={{ fontSize: 11, color: '#6B7280' }}>{s.risk_score}</span></td>
                      <td>{pct(s.delivery_accuracy)}</td>
                      <td style={{ color: s.quantity_variance < -5 ? '#B91C1C' : undefined }}>{pct(s.quantity_variance)}</td>
                      <td>{pct(s.on_time_rate)}</td>
                      <td>{pct(s.unconfirmed_rate)}</td>
                      <td>{fmt(s.total_deliveries)}</td>
                      <td>{s.main_district || '--'}</td>
                      <td>{s.supply_types.join(', ')}</td>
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
