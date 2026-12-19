import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Activity, ArrowRight } from 'lucide-react'
import { api } from '../services/api'

const fmt = (n) => (n == null ? '--' : Number(n).toLocaleString('en-IN'))

// Supply movement at a glance on the main dashboard (limited to the official's area when logged in).
export default function SupplySnapshot() {
  const navigate = useNavigate()
  const [d, setD] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => { api.getSupplyOverview({}).then(setD).catch(() => setFailed(true)) }, [])
  if (failed) return null
  if (!d) return <div className="card" style={{ marginBottom: 20, padding: 18, fontSize: 13, color: '#64748B' }}>Loading supply status…</div>

  const k = d.kpis
  const tiles = [
    ['Shipments', fmt(k.total_shipments), `${fmt(k.awcs)} centres`],
    ['Delivered', fmt(k.delivered), `${fmt(k.delivered_late)} arrived late`],
    ['On the way', fmt(k.on_time), `${fmt(k.high_delay_risk)} likely late (AI)`],
    ['Delayed', fmt(k.delayed), 'past expected time'],
    ['On-time delivery', k.on_time_delivery_pct == null ? '--' : `${k.on_time_delivery_pct}%`, `target ${d.targets.on_time_delivery_pct}%`],
    ['Stock low / out', `${fmt(d.stock.low)} / ${fmt(d.stock.out)}`, 'centre-items'],
    ['Critical alerts', fmt(d.alerts.critical), `${fmt(d.alerts.total)} alerts in all`],
  ]
  const where = d.filters.sector || d.filters.project || d.filters.district || 'Andhra Pradesh'
  return (
    <div className="card" style={{ marginBottom: 24, border: '1px solid #BAE6FD' }}>
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Activity size={16} color="#0284C7" /> Supply status · {where}</div>
          <div className="card-subtitle">
            Eggs and BS kits · as of {new Date(d.data.as_of).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary" style={{ padding: '6px 12px', fontSize: 12 }} onClick={() => navigate('/supply')}>Open Supply Status <ArrowRight size={13} style={{ marginLeft: 4 }} /></button>
        </div>
      </div>
      <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10 }}>
        {tiles.map(([label, value, sub]) => (
          <div key={label} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: '10px 12px' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: '#64748B', textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: '#0F172A' }}>{value}</div>
            <div style={{ fontSize: 11, color: '#64748B' }}>{sub}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
