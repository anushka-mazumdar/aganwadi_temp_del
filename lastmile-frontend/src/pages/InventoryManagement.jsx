import { useEffect, useMemo, useState } from 'react'
import { Package, Truck, CheckCircle, Clock } from 'lucide-react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'
import PlanningFilters, { EMPTY_FILTERS, filterParams } from '../components/PlanningFilters'

const fmt = (v) => (v == null ? '--' : Number(v).toLocaleString('en-IN'))
const COMMODITIES = ['Eggs', 'BS Kit']
const MAX_ROWS = 300

function FulfilmentBadge({ pct }) {
  if (pct == null) return <span style={{ color: '#9CA3AF' }}>--</span>
  const cls = pct < 70 ? 'badge-critical' : pct < 85 ? 'badge-high' : pct < 95 ? 'badge-medium' : 'badge-low'
  return <span className={`badge ${cls}`}>{pct}%</span>
}

export default function InventoryManagement() {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [month, setMonth] = useState('')
  // Each response is stored with the request it answers, so loading and errors follow the current selection.
  const [result, setResult] = useState({ key: null })
  const key = JSON.stringify({ ...filterParams(filters), month })
  const loading = result.key !== key
  const { position = null, pending = null, error = '' } = result

  useEffect(() => {
    let live = true
    const params = JSON.parse(key)
    Promise.all([api.getSupplyPosition(params), api.getUnconfirmedDispatches({ ...params, limit: 200 })])
      .then(([pos, un]) => live && setResult({ key, position: pos, pending: un, error: '' }))
      .catch(e => live && setResult(r => ({ ...r, key, error: e.message || 'Could not load the supply position.' })))
    return () => { live = false }
  }, [key])

  const shown = position?.month
  const totals = useMemo(() => {
    const out = {}
    for (const t of position?.trend || []) if (t.month === shown) out[t.commodity] = t
    return out
  }, [position, shown])

  const charts = useMemo(() => COMMODITIES.map(c => ({
    commodity: c,
    unit: c === 'Eggs' ? 'eggs' : 'kits',
    data: (position?.trend || []).filter(t => t.commodity === c),
  })).filter(c => c.data.length), [position])

  const drill = (row) => {
    if (position.level === 'District') setFilters({ ...filters, district: row.id, project: '', sector_id: '' })
    else if (position.level === 'Project') setFilters({ ...filters, project: row.id, sector_id: '' })
    else if (position.level === 'Sector') setFilters({ ...filters, sector_id: row.id })
  }
  const canDrill = position?.level && position.level !== 'AWC'
  const area = filters.sector_id ? 'this sector' : filters.project || filters.district || 'Andhra Pradesh'
  const rows = position?.breakdown || []

  return (
    <div>
      <PageHeader
        title="Inventory & Demand"
        subtitle="What was indented, dispatched and confirmed received at the Anganwadi centres, for eggs and BS kits, from the department's inventory logs"
        tag="SUPPLY POSITION"
      />

      <PlanningFilters value={filters} onChange={f => setFilters(f)}>
        <div className="form-group">
          <label className="form-label">Month</label>
          <select className="form-control" value={month || shown || ''} onChange={e => setMonth(e.target.value)}>
            {(position?.months || []).map(m => <option key={m}>{m}</option>)}
          </select>
        </div>
      </PlanningFilters>

      {error && <div className="result-box error-box" style={{ marginBottom: 16 }}>{error}</div>}

      {loading && !position ? (
        <div className="empty-state"><span className="loading-spinner" /></div>
      ) : (
        <>
          <div className="kpi-grid" style={{ marginBottom: 24 }}>
            {COMMODITIES.filter(c => totals[c]).map(c => {
              const t = totals[c]
              return [
                <div className="kpi-card" key={`${c}-i`}>
                  <div className="kpi-icon blue"><Package size={18} /></div>
                  <div className="kpi-label">{c} indented · {shown}</div>
                  <div className="kpi-value">{fmt(t.indent)}</div>
                  <div className="kpi-sub">{t.unit} · {fmt(t.dispatched)} dispatched</div>
                </div>,
                <div className={`kpi-card ${t.fulfilment_pct < 85 ? 'critical' : t.fulfilment_pct < 95 ? 'warning' : 'success'}`} key={`${c}-r`}>
                  <div className="kpi-icon green"><CheckCircle size={18} /></div>
                  <div className="kpi-label">{c} confirmed received</div>
                  <div className="kpi-value">{t.fulfilment_pct ?? '--'}%</div>
                  <div className="kpi-sub">{fmt(t.received)} {t.unit} · {fmt(t.gap)} short of indent</div>
                </div>,
              ]
            })}
            <div className="kpi-card warning">
              <div className="kpi-icon yellow"><Clock size={18} /></div>
              <div className="kpi-label">Awaiting AWC confirmation</div>
              <div className="kpi-value">{fmt(pending?.total)}</div>
              <div className="kpi-sub">Dispatches with no receipt{month ? ` in ${month}` : ', all months'}</div>
            </div>
          </div>

          <div className="grid-2" style={{ marginBottom: 20 }}>
            {charts.map(c => (
              <div className="card" key={c.commodity}>
                <div className="card-header">
                  <div>
                    <div className="card-title">{c.commodity} by month</div>
                    <div className="card-subtitle">{area} · {c.unit}</div>
                  </div>
                </div>
                <div className="card-body">
                  <ResponsiveContainer width="100%" height={230}>
                    <BarChart data={c.data}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                      <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 10 }} tickFormatter={v => Number(v).toLocaleString('en-IN', { notation: 'compact' })} width={56} />
                      <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={v => fmt(v)} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="indent" name="Indented" fill="#CBD5E1" />
                      <Bar dataKey="dispatched" name="Dispatched" fill="#60A5FA" />
                      <Bar dataKey="received" name="Received" fill="#16A34A" />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ))}
          </div>

          <div className="card" style={{ marginBottom: 20 }}>
            <div className="card-header">
              <div>
                <div className="card-title">By {position?.level?.toLowerCase() || 'area'} · {shown}</div>
                <div className="card-subtitle">
                  Lowest share received first{canDrill ? ` · click a ${position.level.toLowerCase()} to open it` : ''}
                  {rows.length > MAX_ROWS ? ` · showing ${MAX_ROWS} of ${rows.length}` : ''}
                </div>
              </div>
              {(filters.district || filters.project || filters.sector_id) && (
                <button className="btn btn-outline" style={{ padding: '6px 12px', fontSize: 12 }}
                  onClick={() => setFilters(filters.sector_id ? { ...filters, sector_id: '' }
                    : filters.project ? { ...filters, project: '' } : { ...filters, district: '' })}>
                  Up one level
                </button>
              )}
            </div>
            <div style={{ overflowX: 'auto', maxHeight: 460, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{position?.level || 'Area'}</th><th>Commodity</th><th>Indented</th><th>Dispatched</th>
                    <th>Received</th><th>Short of indent</th><th>Received %</th><th>Unconfirmed</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={8} style={{ textAlign: 'center', padding: 24, color: '#6B7280' }}>No records for this selection</td></tr>
                  ) : rows.slice(0, MAX_ROWS).map(r => (
                    <tr key={`${r.id}-${r.commodity}`} onClick={canDrill ? () => drill(r) : undefined} style={{ cursor: canDrill ? 'pointer' : 'default' }}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#111827' }}>{r.name}</div>
                        {position.level === 'AWC' && <div style={{ fontSize: 11, color: '#6B7280' }}>{r.id}</div>}
                      </td>
                      <td>{r.commodity}</td>
                      <td>{fmt(r.indent)}</td>
                      <td>{fmt(r.dispatched)}</td>
                      <td>{fmt(r.received)}</td>
                      <td style={{ color: r.gap ? '#B91C1C' : '#6B7280' }}>{fmt(r.gap)}</td>
                      <td><FulfilmentBadge pct={r.fulfilment_pct} /></td>
                      <td>{fmt(r.unconfirmed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">Dispatches awaiting AWC confirmation</div>
                <div className="card-subtitle">
                  Dispatched with no receipt recorded, largest first
                  {pending?.total > (pending?.rows?.length || 0) ? ` · showing ${pending.rows.length} of ${fmt(pending.total)}` : ''}
                </div>
              </div>
              <Truck size={18} color="#6B7280" />
            </div>
            <div style={{ overflowX: 'auto', maxHeight: 420, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr><th>AWC</th><th>Sector / Project</th><th>Commodity</th><th>Month</th><th>Dispatched</th><th>Supplier</th></tr>
                </thead>
                <tbody>
                  {(pending?.rows || []).length === 0 ? (
                    <tr><td colSpan={6} style={{ textAlign: 'center', padding: 24, color: '#6B7280' }}>Every dispatch here has a receipt</td></tr>
                  ) : pending.rows.map((r, i) => (
                    <tr key={i}>
                      <td><div style={{ fontWeight: 600 }}>{r.awc_name}</div><div style={{ fontSize: 11, color: '#6B7280' }}>{r.awc_id}</div></td>
                      <td><div>{r.sector}</div><div style={{ fontSize: 11, color: '#6B7280' }}>{r.project} · {r.district}</div></td>
                      <td>{r.commodity}{r.commodity === 'Eggs' ? ` (phase ${r.line.slice(1)})` : ''}</td>
                      <td>{r.month}</td>
                      <td>{fmt(r.dispatched)} {r.unit}</td>
                      <td style={{ fontSize: 12 }}>{r.supplier}</td>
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
