import { useEffect, useState } from 'react'
import { TrendingUp, TrendingDown, X } from 'lucide-react'
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell
} from 'recharts'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'
import PlanningFilters, { EMPTY_FILTERS, filterParams } from '../components/PlanningFilters'

const fmt = (v) => (v == null ? '--' : Number(v).toLocaleString('en-IN'))
const compact = (v) => Number(v).toLocaleString('en-IN', { notation: 'compact' })
const MAX_ROWS = 300
const RISKS = ['Critical', 'High', 'Medium', 'Low']
const RISK_COLOR = { Critical: '#DC2626', High: '#F97316', Medium: '#EAB308', Low: '#16A34A', 'No indent': '#9CA3AF' }

function RiskBadge({ level }) {
  if (!level) return <span style={{ color: '#9CA3AF' }}>No indent</span>
  return <span className={`badge badge-${level.toLowerCase()}`}>{level}</span>
}

function Trend({ pct }) {
  if (pct == null) return <span style={{ color: '#9CA3AF' }}>--</span>
  const up = pct >= 0
  return (
    <span style={{ color: up ? '#15803D' : '#B91C1C', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
      {up ? <TrendingUp size={13} /> : <TrendingDown size={13} />}{up ? '+' : ''}{pct}%
    </span>
  )
}

function CommodityCard({ c, nextMonth }) {
  const data = [
    ...c.history.map(h => ({ month: h.month, value: h.indent, kind: 'history' })),
    { month: `${nextMonth} (forecast)`, value: c.forecast, kind: 'forecast' },
  ]
  const bands = [...RISKS, 'No indent']
  const totalAwcs = bands.reduce((s, b) => s + (c.awcs_by_risk[b] || 0), 0)
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="card-title">{c.commodity}: indent by month and {nextMonth} forecast</div>
          <div className="card-subtitle">{c.unit} · forecast {fmt(c.forecast)}</div>
        </div>
      </div>
      <div className="card-body">
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
            <XAxis dataKey="month" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} tickFormatter={compact} width={56} />
            <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} formatter={v => [fmt(v), 'Indent']} />
            <Bar dataKey="value">
              {data.map(d => <Cell key={d.month} fill={d.kind === 'forecast' ? '#2563EB' : '#CBD5E1'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, margin: '12px 0', fontSize: 12 }}>
          <div><div style={{ color: '#6B7280' }}>Last month indent</div><div style={{ fontWeight: 700 }}>{fmt(c.last_indent)}</div></div>
          <div><div style={{ color: '#6B7280' }}>Confirmed received</div><div style={{ fontWeight: 700 }}>{fmt(c.last_received)} ({c.fulfilment_pct ?? '--'}%)</div></div>
          <div><div style={{ color: '#6B7280' }}>Awaiting confirmation</div><div style={{ fontWeight: 700 }}>{fmt(c.unconfirmed)}</div></div>
        </div>
        <div style={{ fontSize: 12, color: '#6B7280', marginBottom: 6 }}>AWCs by share of last month&apos;s indent received</div>
        <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: '#F3F4F6' }}>
          {bands.map(b => (c.awcs_by_risk[b] ? (
            <div key={b} title={`${b}: ${fmt(c.awcs_by_risk[b])}`}
              style={{ width: `${(100 * c.awcs_by_risk[b]) / (totalAwcs || 1)}%`, background: RISK_COLOR[b] }} />
          ) : null))}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8, fontSize: 11 }}>
          {bands.map(b => (
            <span key={b} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: RISK_COLOR[b] }} />{b}: {fmt(c.awcs_by_risk[b] || 0)}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function AwcDetail({ awcId, onClose }) {
  const [state, setState] = useState({ id: null })
  useEffect(() => {
    let live = true
    api.getAwcForecast(awcId)
      .then(d => live && setState({ id: awcId, data: d }))
      .catch(e => live && setState({ id: awcId, error: e.message || 'Could not load this AWC.' }))
    return () => { live = false }
  }, [awcId])
  const d = state.id === awcId ? state.data : null
  const error = state.id === awcId ? state.error : ''
  return (
    <div className="card" style={{ marginBottom: 20, borderColor: '#93C5FD' }}>
      <div className="card-header">
        <div>
          <div className="card-title">{d ? `${d.awc_name} (${d.awc_id})` : `AWC ${awcId}`}</div>
          <div className="card-subtitle">{d ? `${d.sector} · ${d.project} · ${d.district} · forecast for ${d.next_month}` : 'Each supply line by month'}</div>
        </div>
        <button className="btn btn-outline" style={{ padding: '6px 10px' }} onClick={onClose} aria-label="Close"><X size={14} /></button>
      </div>
      {error && <div className="result-box error-box">{error}</div>}
      {!d && !error && <div className="empty-state"><span className="loading-spinner" /></div>}
      {d && (
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>Supply line</th><th>Supplier</th>
                {d.lines[0]?.months.map(m => <th key={m.month}>{m.month}<div style={{ fontWeight: 400, fontSize: 10 }}>indent / received</div></th>)}
                <th>Forecast</th>
              </tr>
            </thead>
            <tbody>
              {d.lines.map(l => (
                <tr key={l.line}>
                  <td style={{ fontWeight: 600 }}>{l.commodity === 'Eggs' ? `Eggs, phase ${l.line.slice(1)}` : l.line}</td>
                  <td style={{ fontSize: 12 }}>{l.supplier || '--'}</td>
                  {l.months.map(m => (
                    <td key={m.month}>
                      {fmt(m.indent)} / <span style={{ color: m.received < m.indent ? '#B91C1C' : '#15803D' }}>{fmt(m.received)}</span>
                      {m.unconfirmed ? <div style={{ fontSize: 10, color: '#B45309' }}>receipt not confirmed</div> : null}
                    </td>
                  ))}
                  <td style={{ fontWeight: 700 }}>{fmt(l.forecast)} {l.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function DemandForecast() {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [risk, setRisk] = useState('')
  const [awc, setAwc] = useState(null)
  const [result, setResult] = useState({ key: null })
  const key = JSON.stringify({ ...filterParams(filters), risk_level: risk })
  const loading = result.key !== key
  const { forecast = null, summary = null, error = '' } = result

  useEffect(() => {
    let live = true
    const params = JSON.parse(key)
    const { risk_level, ...area } = params
    Promise.all([api.getForecasts({ ...area, risk_level }), api.getForecastSummary(area)])
      .then(([f, s]) => live && setResult({ key, forecast: f, summary: s, error: '' }))
      .catch(e => live && setResult(r => ({ ...r, key, error: e.message || 'Could not load the forecast.' })))
    return () => { live = false }
  }, [key])

  const level = forecast?.level
  const rows = forecast?.rows || []
  const drill = (row) => {
    if (level === 'District') setFilters({ ...filters, district: row.id, project: '', sector_id: '' })
    else if (level === 'Project') setFilters({ ...filters, project: row.id, sector_id: '' })
    else if (level === 'Sector') setFilters({ ...filters, sector_id: row.id })
    else if (level === 'AWC') setAwc(row.id)
  }
  const up = () => setFilters(filters.sector_id ? { ...filters, sector_id: '' }
    : filters.project ? { ...filters, project: '' } : { ...filters, district: '', project: '', sector_id: '' })
  const months = forecast?.months || summary?.months || []
  const next = forecast?.next_month || summary?.next_month

  return (
    <div>
      <PageHeader
        title="Demand Forecast"
        subtitle="Next month's egg and BS-kit indent for every district, project, sector and AWC, from the department's inventory logs"
        tag="FORECAST"
      />

      <PlanningFilters value={filters} onChange={f => { setFilters(f); setAwc(null) }}>
        <div className="form-group">
          <label className="form-label">Risk band</label>
          <select className="form-control" value={risk} onChange={e => setRisk(e.target.value)}>
            <option value="">All bands</option>
            {RISKS.map(r => <option key={r}>{r}</option>)}
          </select>
        </div>
      </PlanningFilters>

      <div className="result-box" style={{ marginBottom: 16, fontSize: 13 }}>
        <strong>How this is worked out.</strong> Forecast for {next || 'next month'} = 50% of the latest month&apos;s indent
        + 30% of the month before + 20% of the month before that ({months.join(', ') || 'the last three months'}).
        Risk band = share of last month&apos;s indent that the AWCs confirmed receiving: below 70% Critical, 70-85% High,
        85-95% Medium, 95% and above Low. Dispatches with no receipt yet count as not received.
      </div>

      {error && <div className="result-box error-box" style={{ marginBottom: 16 }}>{error}</div>}

      {loading && !forecast ? (
        <div className="empty-state"><span className="loading-spinner" /></div>
      ) : (
        <>
          {summary?.commodities?.length ? (
            <div className="grid-2" style={{ marginBottom: 20 }}>
              {summary.commodities.map(c => <CommodityCard key={c.commodity} c={c} nextMonth={next} />)}
            </div>
          ) : (
            <div className="card" style={{ marginBottom: 20 }}>
              <div className="empty-state">No egg or BS-kit records for this selection.</div>
            </div>
          )}

          {awc && <AwcDetail awcId={awc} onClose={() => setAwc(null)} />}

          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">By {level?.toLowerCase() || 'area'} · forecast for {next}</div>
                <div className="card-subtitle">
                  Lowest share received first · click a {level?.toLowerCase() || 'row'} to {level === 'AWC' ? 'see its supply lines' : 'open it'}
                  {rows.length > MAX_ROWS ? ` · showing the first ${MAX_ROWS} of ${fmt(rows.length)}` : ''}
                  {loading ? ' · updating' : ''}
                </div>
              </div>
              {(filters.district || filters.project || filters.sector_id) && (
                <button className="btn btn-outline" style={{ padding: '6px 12px', fontSize: 12 }} onClick={up}>Up one level</button>
              )}
            </div>
            <div style={{ overflowX: 'auto', maxHeight: 520, overflowY: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{level || 'Area'}</th><th>Commodity</th><th>AWCs</th>
                    {months.map(m => <th key={m}>{m}</th>)}
                    <th>Forecast {next}</th><th>Change</th><th>Received last month</th><th>Short of indent</th><th>Risk</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr><td colSpan={9 + months.length} style={{ textAlign: 'center', padding: 24, color: '#6B7280' }}>No records for this selection</td></tr>
                  ) : rows.slice(0, MAX_ROWS).map(r => (
                    <tr key={`${r.id}-${r.commodity}`} onClick={() => drill(r)} style={{ cursor: 'pointer' }}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#111827' }}>{r.name}</div>
                        {level === 'AWC' && <div style={{ fontSize: 11, color: '#6B7280' }}>{r.id}</div>}
                      </td>
                      <td>{r.commodity}</td>
                      <td>{fmt(r.awcs)}</td>
                      {r.history.map((h, i) => <td key={i}>{fmt(h)}</td>)}
                      <td style={{ fontWeight: 700 }}>{fmt(r.forecast)} <span style={{ fontSize: 11, color: '#6B7280' }}>{r.unit}</span></td>
                      <td><Trend pct={r.trend_pct} /></td>
                      <td>{fmt(r.last_received)} {r.fulfilment_pct != null && <span style={{ fontSize: 11, color: '#6B7280' }}>({r.fulfilment_pct}%)</span>}</td>
                      <td style={{ color: r.shortfall ? '#B91C1C' : '#6B7280' }}>{fmt(r.shortfall)}</td>
                      <td><RiskBadge level={r.risk_level} /></td>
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
