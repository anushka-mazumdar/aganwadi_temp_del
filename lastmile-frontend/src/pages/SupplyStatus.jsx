import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid, ReferenceLine } from 'recharts'
import { Truck, CheckCircle2, Clock, AlertTriangle, Target, PackageX, ShieldAlert, ChevronRight, MapPin } from 'lucide-react'
import { api } from '../services/api'
import { useOfficial } from '../services/official'
import PageHeader from '../components/PageHeader'
import { TRACKED_COMMODITIES } from '../constants/commodities'

const COMMODITIES = TRACKED_COMMODITIES
const STATUS_COLOR = { Delivered: '#15803D', 'On Time': '#0284C7', Delayed: '#B45309' }
const LEVEL_LABEL = { state: 'State', district: 'District', project: 'ICDS Project', sector: 'Sector', awc: 'Anganwadi Centre' }
const CHILD_LABEL = { district: 'Districts', project: 'ICDS Projects', sector: 'Sectors', awc: 'Anganwadi Centres' }
const fmt = (n) => (n == null ? '--' : Number(n).toLocaleString('en-IN'))
const pct = (n) => (n == null ? '--' : `${n}%`)
const when = (t) => (t ? new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '--')

function Kpi({ label, value, sub, icon: Icon, tone = 'info' }) {
  return (
    <div className={`kpi-card ${tone}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
      <div className={`kpi-icon ${tone}`}><Icon size={18} /></div>
    </div>
  )
}

function StatusBar({ k }) {
  const parts = [['Delivered', k.delivered], ['On Time', k.on_time], ['Delayed', k.delayed]]
  const total = parts.reduce((s, [, v]) => s + v, 0) || 1
  return (
    <div>
      <div style={{ display: 'flex', height: 14, borderRadius: 7, overflow: 'hidden', background: '#E2E8F0' }}>
        {parts.map(([s, v]) => v > 0 && <div key={s} title={`${s}: ${v}`} style={{ width: `${(v / total) * 100}%`, background: STATUS_COLOR[s] }} />)}
      </div>
      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 8, fontSize: 12, color: '#334155' }}>
        {parts.map(([s, v]) => (
          <span key={s} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: STATUS_COLOR[s] }} />
            <strong>{s}</strong> {fmt(v)}
          </span>
        ))}
      </div>
    </div>
  )
}

function Journey({ s }) {
  return (
    <div style={{ display: 'flex', gap: 0, flexWrap: 'wrap', alignItems: 'flex-start' }}>
      {s.journey.map((j, i) => (
        <div key={i} style={{ display: 'flex', alignItems: 'flex-start' }}>
          <div style={{ minWidth: 120, maxWidth: 160 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span style={{ width: 10, height: 10, borderRadius: '50%', background: j.done ? '#15803D' : j.active ? (s.status === 'Delayed' ? '#B45309' : '#0284C7') : '#CBD5E1' }} />
              <span style={{ fontSize: 11, fontWeight: 700, color: '#0F172A' }}>{j.stage}</span>
            </div>
            <div style={{ fontSize: 11, color: '#475569', marginLeft: 16 }}>{j.event}</div>
            {j.time && <div style={{ fontSize: 10, color: '#94A3B8', marginLeft: 16 }}>{when(j.time)}</div>}
          </div>
          {i < s.journey.length - 1 && <ChevronRight size={14} color="#94A3B8" style={{ margin: '0 4px' }} />}
        </div>
      ))}
    </div>
  )
}

function StatusChip({ status, risk }) {
  const c = STATUS_COLOR[status]
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
      <span style={{ fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 10, background: `${c}18`, color: c }}>{status}</span>
      {status === 'On Time' && risk >= 0.35 && (
        <span className={`badge ${risk >= 0.6 ? 'badge-high' : 'badge-medium'}`} title="Predicted chance of arriving late">{Math.round(risk * 100)}% late risk</span>
      )}
    </span>
  )
}

export default function SupplyStatus() {
  const navigate = useNavigate()
  const official = useOfficial()
  const [params, setParams] = useSearchParams()
  const filters = useMemo(() => Object.fromEntries(['district', 'project', 'sector', 'awc_id', 'commodity', 'month', 'source']
    .map(k => [k, params.get(k) || '']).filter(([, v]) => v)), [params])
  const [data, setData] = useState(null)
  const [moves, setMoves] = useState(null)
  const [stock, setStock] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let current = true // ignore a reply for filters that have since changed
    setLoading(true)
    api.getSupplyOverview(filters)
      .then(d => { if (current) { setData(d); setError('') } })
      .catch(e => { if (current) setError(e.message || 'Could not load supply status') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [filters, official?.phone_masked])

  const level = data?.level
  const scope = data?.filters || {}
  useEffect(() => {
    if (level === 'awc' || level === 'sector') {
      api.getSupplyMovements({ ...filters, open_only: level === 'sector', limit: level === 'sector' ? 12 : 40 }).then(setMoves).catch(() => setMoves(null))
      api.getSupplyStock({ ...filters, limit: level === 'sector' ? 25 : 60 }).then(setStock).catch(() => setStock(null))
    } else { setMoves(null); setStock(null) }
  }, [level, filters])

  const go = (next) => {
    const p = new URLSearchParams()
    Object.entries({ source: filters.source, ...next }).forEach(([k, v]) => v && p.set(k, v))
    setParams(p)
  }
  const drill = (row) => {
    const key = { district: 'district', project: 'project', sector: 'sector', awc: 'awc_id' }[data.child_level]
    go({ ...scope, [key]: row.key, commodity: filters.commodity, month: filters.month })
  }
  const crumbs = [['state', 'Andhra Pradesh', {}]]
  if (scope.district) crumbs.push(['district', scope.district, { district: scope.district }])
  if (scope.project) crumbs.push(['project', scope.project, { district: scope.district, project: scope.project }])
  if (scope.sector) crumbs.push(['sector', scope.sector, { district: scope.district, project: scope.project, sector: scope.sector }])
  if (scope.awc_id) crumbs.push(['awc', moves?.shipments?.[0]?.destination_name || scope.awc_id, scope])
  // An official cannot go above their own area (the server enforces this too).
  const ORDER = ['state', 'district', 'project', 'sector', 'awc']
  const home = official ? (official.sector ? 'sector' : official.project ? 'project' : official.district ? 'district' : 'state') : 'state'
  const locked = (lvl) => ORDER.indexOf(lvl) < ORDER.indexOf(home)

  if (loading && !data) {
    return <div className="empty-state"><div className="loading-spinner" style={{ width: 32, height: 32, margin: '0 auto' }} /><p style={{ marginTop: 16 }}>Working out supply status…</p></div>
  }
  if (error && !data) return <div role="alert" className="card"><div className="card-body">{error}</div></div>

  const k = data.kpis
  const T = data.targets

  return (
    <div>
      <PageHeader
        title="Supply Status"
        subtitle="Eggs and BS kits dispatched to every Anganwadi Centre, from the department dispatch records and worker confirmations"
        tag="STATE → DISTRICT → PROJECT → SECTOR → AWC"
      />
      {error && <div role="alert" style={{ marginBottom: 12, padding: '10px 14px', borderRadius: 10, background: '#FFF7ED', border: '1px solid #FED7AA', color: '#9A3412', fontSize: 13 }}>{error}</div>}

      {/* Which data */}
      <div role="radiogroup" aria-label="Data source" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        {[['', 'Eggs and BS kits', 'department dispatch records + worker confirmations'], ['department', 'BS kits only', 'department BS-kit delivery records + worker confirmations']].map(([v, label, sub]) => {
          const on = (filters.source || '') === v
          return (
            <button key={v || 'movements'} role="radio" aria-checked={on} onClick={() => go({ source: v })}
              style={{ textAlign: 'left', padding: '8px 14px', borderRadius: 10, cursor: 'pointer', font: 'inherit',
                border: `1.5px solid ${on ? '#0284C7' : '#CBD5E1'}`, background: on ? '#F0F9FF' : '#FFFFFF' }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: on ? '#075985' : '#334155' }}>{label}</div>
              <div style={{ fontSize: 11, color: '#64748B' }}>{sub}</div>
            </button>
          )
        })}
      </div>
      {loading && (
        <div role="status" style={{ position: 'sticky', top: 8, zIndex: 5, marginBottom: 12, padding: '8px 14px', borderRadius: 10,
          background: '#EFF6FF', border: '1px solid #BFDBFE', color: '#1E40AF', fontSize: 13, fontWeight: 600, display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className="loading-spinner" style={{ width: 14, height: 14 }} /> Updating for the new filter…
        </div>
      )}
      {data.data.assumptions?.length > 0 && (
        <div role="note" style={{ marginBottom: 12, fontSize: 12, color: '#475569' }}>Assumption: {data.data.assumptions.join(' ')}</div>
      )}

      {/* Where am I */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-body" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
          <nav aria-label="Level" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 4, fontSize: 14 }}>
            {crumbs.map(([lvl, name, f], i) => (
              <span key={lvl} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {i > 0 && <ChevronRight size={14} color="#94A3B8" />}
                {i < crumbs.length - 1 && !locked(lvl) ? (
                  <button onClick={() => go({ ...f, commodity: filters.commodity, month: filters.month })} style={{ background: 'none', border: 'none', color: '#0369A1', cursor: 'pointer', fontWeight: 600, padding: 0, font: 'inherit' }}>{name}</button>
                ) : <strong>{name}</strong>}
                <span style={{ fontSize: 10, color: '#94A3B8', textTransform: 'uppercase' }}>{LEVEL_LABEL[lvl]}</span>
              </span>
            ))}
          </nav>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Commodity
              <select value={filters.commodity || ''} onChange={e => go({ ...scope, commodity: e.target.value, month: filters.month })} style={{ display: 'block', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}>
                <option value="">Eggs and BS kits</option>
                {COMMODITIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Dispatch month
              <select value={filters.month || ''} onChange={e => go({ ...scope, commodity: filters.commodity, month: e.target.value })} style={{ display: 'block', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}>
                <option value="">All months</option>
                {data.months.map(mo => <option key={mo} value={mo}>{new Date(`${mo}-01`).toLocaleString('en-IN', { month: 'short', year: 'numeric' })}</option>)}
              </select>
            </label>
          </div>
        </div>
      </div>

      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <Kpi label="Shipments" value={fmt(k.total_shipments)} sub={`${fmt(k.awcs)} centres`} icon={Truck} />
        <Kpi label="Delivered" value={fmt(k.delivered)} sub={`${fmt(k.delivered_late)} arrived late`} icon={CheckCircle2} tone="success" />
        <Kpi label="On the way" value={fmt(k.on_time)} sub={`${fmt(k.high_delay_risk)} likely to be late (AI)`} icon={Clock} />
        <Kpi label="Delayed" value={fmt(k.delayed)} sub={k.avg_hours_late ? `late shipments average ${k.avg_hours_late} h` : 'none overdue'} icon={AlertTriangle} tone="warning" />
        <Kpi label="On-time delivery" value={pct(k.on_time_delivery_pct)} sub={`Target ${T.on_time_delivery_pct}%`} icon={Target}
          tone={k.on_time_delivery_pct >= T.on_time_delivery_pct ? 'success' : 'warning'} />
        <Kpi label="Stock low / out" value={`${fmt(data.stock.low)} / ${fmt(data.stock.out)}`} sub={`of ${fmt(data.stock.awc_items_tracked)} centre-items`} icon={PackageX} tone={data.stock.out ? 'warning' : 'success'} />
        <Kpi label="Alerts" value={fmt(data.alerts.total)} sub={`${fmt(data.alerts.critical)} critical`} icon={ShieldAlert} tone={data.alerts.critical ? 'critical' : 'info'} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16, marginBottom: 16 }}>
        <div className="card">
          <div className="card-header"><div>
            <div className="card-title">Supply status</div>
            <div className="card-subtitle">Worked out from dispatch, expected and receipt times</div>
          </div></div>
          <div className="card-body">
            <StatusBar k={k} />
            <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginTop: 16, fontSize: 13, color: '#334155' }}>
              <div><div style={{ fontSize: 11, color: '#64748B' }}>Receipt recorded</div><strong>{pct(k.receipt_tracked_pct)}</strong> of shipments due</div>
              <div><div style={{ fontSize: 11, color: '#64748B' }}>Short deliveries</div><strong>{fmt(k.short_deliveries)}</strong></div>
              <button className="btn btn-outline" style={{ padding: '6px 10px', fontSize: 12 }} onClick={() => navigate(`/alerts`)}>Open alerts</button>
            </div>
          </div>
        </div>
        <div className="card">
          <div className="card-header"><div>
            <div className="card-title">On-time delivery by month</div>
            <div className="card-subtitle">Share of due shipments that reached the AWC on time · target {T.on_time_delivery_pct}%</div>
          </div></div>
          <div className="card-body" style={{ height: 200 }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.trend} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#E2E8F0" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} unit="%" />
                <Tooltip formatter={(v) => [`${v}%`, 'On time']} />
                <ReferenceLine y={T.on_time_delivery_pct} stroke="#64748B" strokeDasharray="4 4" label={{ value: 'Target', fontSize: 10, fill: '#64748B', position: 'insideTopRight' }} />
                <Line type="monotone" dataKey="on_time_delivery_pct" stroke="#0284C7" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-header"><div>
          <div className="card-title">By commodity</div>
          <div className="card-subtitle">Eggs and BS kits, supplier to AWC</div>
        </div></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Commodity</th><th>Route</th><th>Shipments</th><th>Delivered</th><th>On the way</th><th>Delayed</th><th>On time %</th><th>Likely late</th><th>Stock OK / low / out (est.)</th></tr></thead>
            <tbody>
              {data.by_commodity.map(c => (
                <tr key={c.commodity}>
                  <td style={{ fontWeight: 700 }}>{c.commodity}</td>
                  <td style={{ fontSize: 12, color: '#475569' }}>{c.flow}</td>
                  <td>{fmt(c.total_shipments)}</td><td>{fmt(c.delivered)}</td><td>{fmt(c.on_time)}</td>
                  <td style={{ color: c.delayed ? STATUS_COLOR.Delayed : undefined, fontWeight: c.delayed ? 700 : 400 }}>{fmt(c.delayed)}</td>
                  <td>{pct(c.on_time_delivery_pct)}</td><td>{fmt(c.high_delay_risk)}</td>
                  <td>{fmt(c.stock_ok)} / {fmt(c.stock_low)} / {fmt(c.stock_out)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {data.children.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-header"><div>
            <div className="card-title">{CHILD_LABEL[data.child_level]}</div>
            <div className="card-subtitle">Lowest on-time delivery first. Select a row to go one level down.</div>
          </div></div>
          <div style={{ overflowX: 'auto', maxHeight: 520, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr><th>{LEVEL_LABEL[data.child_level]}</th>{data.child_level !== 'awc' && <th>AWCs</th>}<th>Shipments</th><th>Delivered</th><th>Delayed</th><th>On time %</th><th>Likely late</th><th>Stock low/out</th><th>Critical alerts</th></tr></thead>
              <tbody>
                {data.children.map(r => (
                  <tr key={r.key} onClick={() => drill(r)} style={{ cursor: 'pointer' }} tabIndex={0} onKeyDown={e => e.key === 'Enter' && drill(r)}>
                    <td style={{ fontWeight: 600, color: '#0369A1' }}>{r.name}{r.awc_id && <div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{r.awc_id} · {fmt(r.beneficiaries)} beneficiaries</div>}</td>
                    {data.child_level !== 'awc' && <td>{fmt(r.awcs)}</td>}
                    <td>{fmt(r.total_shipments)}</td><td>{fmt(r.delivered)}</td>
                    <td style={{ color: r.delayed ? STATUS_COLOR.Delayed : undefined, fontWeight: r.delayed ? 700 : 400 }}>{fmt(r.delayed)}</td>
                    <td>{pct(r.on_time_delivery_pct)}</td><td>{fmt(r.high_delay_risk)}</td><td>{fmt(r.stock_low_or_out)}</td><td>{fmt(r.critical_alerts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {stock && stock.stock.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-header"><div>
            <div className="card-title">Stock at {level === 'awc' ? 'this centre' : 'centres in this sector'}</div>
            <div className="card-subtitle">{stock.method}</div>
          </div></div>
          <div style={{ overflowX: 'auto', maxHeight: 360, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr>{level !== 'awc' && <th>AWC</th>}<th>Commodity</th><th>Days left</th><th>Status</th><th>Last received</th><th>Next shipment</th></tr></thead>
              <tbody>
                {stock.stock.map(s => (
                  <tr key={`${s.awc_id}-${s.commodity}`}>
                    {level !== 'awc' && <td style={{ fontWeight: 600 }}>{s.awc_name}</td>}
                    <td>{s.commodity}</td>
                    <td style={{ fontWeight: 700 }}>{s.days_left}</td>
                    <td><span className={`badge ${s.stock_status === 'OK' ? 'badge-low' : s.stock_status === 'Low' ? 'badge-medium' : 'badge-high'}`}>{s.stock_status}</span>{s.runs_out_before_next && <div style={{ fontSize: 11, color: '#9A3412' }}>runs out before next arrives</div>}</td>
                    <td style={{ fontSize: 12 }}>{fmt(s.last_received_qty)} {s.unit} · {when(s.last_received)}</td>
                    <td style={{ fontSize: 12 }}>{s.next_shipment ? `${s.next_shipment} · ${s.next_status} · ETA ${when(s.next_arrival)}` : 'None dispatched'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {moves && moves.shipments.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-header"><div>
            <div className="card-title">{level === 'awc' ? 'Shipments to this centre' : 'Shipments on the way in this sector'}</div>
            <div className="card-subtitle">Delayed and likely-late first · {fmt(moves.total)} in total</div>
          </div></div>
          <div className="card-body" style={{ display: 'grid', gap: 12 }}>
            {moves.shipments.map(s => (
              <div key={s.shipment_id} style={{ border: '1px solid #E2E8F0', borderLeft: `4px solid ${STATUS_COLOR[s.status]}`, borderRadius: 10, padding: 12 }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                  <div>
                    <strong>{s.commodity}</strong> · {fmt(s.quantity)} {s.unit} <span style={{ fontSize: 12, color: '#64748B' }}>· {s.shipment_id} · vehicle {s.vehicle_id}</span>
                    {level !== 'awc' && <div style={{ fontSize: 12, color: '#475569' }}><MapPin size={11} /> {s.destination_name}</div>}
                  </div>
                  <StatusChip status={s.status} risk={s.delay_risk} />
                </div>
                <Journey s={s} />
                {s.risk_reasons?.length > 0 && s.status === 'On Time' && s.delay_risk >= 0.35 && (
                  <div style={{ marginTop: 8, fontSize: 12, color: '#92400E' }}>Why it may be late: {s.risk_reasons.join(' · ')}</div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      <div style={{ fontSize: 12, color: '#64748B', marginBottom: 20 }}>
        Status as of {new Date(data.data.as_of).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}{data.data.as_of_is_last_record ? ' (the latest record in the file)' : ''} · {fmt(data.data.rows)} movements · {data.data.data_source}
      </div>
    </div>
  )
}
