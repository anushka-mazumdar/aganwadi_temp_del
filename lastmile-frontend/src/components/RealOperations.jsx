import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell
} from 'recharts'
import { AlertTriangle, CheckCircle, Clock, MapPin, Package, Info, FileText } from 'lucide-react'
import { RISK_RAMP } from '../constants/chartColors'
import RiskLegend from './RiskLegend'

// Single set of risk thresholds (percent of AWCs / percent short) used across this section.
const RISK = { critical: 40, high: 25, medium: 10 }
const riskLevel = (pct) =>
  pct == null ? 'low' : pct >= RISK.critical ? 'critical' : pct >= RISK.high ? 'high' : pct >= RISK.medium ? 'medium' : 'low'
const RISK_COLOR = RISK_RAMP

const fmt = (n) => (n == null ? '--' : Number(n).toLocaleString('en-IN'))
const pct = (n) => (n == null ? '--' : `${n}%`)

function SourceTag({ children }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 600,
      color: '#475569', background: '#F1F5F9', borderRadius: 6, padding: '2px 8px', marginTop: 6
    }}>
      <FileText size={10} /> {children}
    </span>
  )
}

function Kpi({ label, value, sub, source, variant, icon }) {
  return (
    <div className={`kpi-card ${variant}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
      {source && <SourceTag>{source}</SourceTag>}
      <div className={`kpi-icon ${variant}`}>{icon}</div>
    </div>
  )
}

function Card({ title, subtitle, source, children, bodyStyle }) {
  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="card-title">{title}</div>
          {subtitle && <div className="card-subtitle">{subtitle}</div>}
        </div>
      </div>
      <div className="card-body" style={bodyStyle}>
        {children}
        {source && <SourceTag>{source}</SourceTag>}
      </div>
    </div>
  )
}

export default function RealOperations({ ops, balamrutham, milk, poshan }) {
  if (!ops) {
    return (
      <div className="card" style={{ padding: 20, textAlign: 'center', color: '#64748B' }}>
        Operations data is unavailable right now.
      </div>
    )
  }

  const k = ops.kpis
  const b = ops.bskit
  const districts = ops.districts || []
  const lowest = districts.filter(d => d.eggs_received_pct != null).slice(0, 10)
  const shortPct = (d) => (d.eggs_received_pct == null ? null : Math.round((100 - d.eggs_received_pct) * 10) / 10)
  const month = k.latest_month || 'latest month'
  const notLoaded = [
    (!balamrutham || balamrutham.available === false) && 'Balamrutham indent vs received (CAG audit)',
    (!milk || milk.available === false) && 'Milk short supply by ICDS project (CAG audit)',
    (!poshan || poshan.available === false) && 'Nutrition outcomes (Poshan Tracker)',
  ].filter(Boolean)

  return (
    <div>
      <div style={{ margin: '24px 0 16px' }}>
        <h2 style={{ fontSize: 18, fontWeight: 800, color: '#334155', margin: 0 }}>Operations Overview</h2>
        <p style={{ margin: '4px 0 0', color: '#64748B', fontSize: 13 }}>
          Built from the department's AWC master, supplier file and BS Kit and egg inventory logs.
        </p>
      </div>

      {/* KPI row */}
      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
        <Kpi
          label="Receipt Confirmed"
          value={pct(k.bskit_receipt_confirmed_pct)}
          sub={`${fmt(b.status_counts?.DELIVERED)} of ${fmt(b.deliveries)} BS Kit deliveries · avg ${k.bskit_avg_transit_days ?? '--'} days`}
          source={ops.delivery_scope?.label}
          variant="success" icon={<CheckCircle size={18} />}
        />
        <Kpi
          label="Awaiting Confirmation"
          value={fmt(k.bskit_awcs_unconfirmed)}
          sub={`AWCs · ${fmt(b.kits_receipt_confirmed)} of ${fmt(b.kits_dispatched)} kits confirmed overall`}
          source={ops.delivery_scope?.label}
          variant="warning" icon={<Clock size={18} />}
        />
        <Kpi
          label="Receipt Anomalies"
          value={fmt(k.bskit_awcs_with_anomaly)}
          sub="AWCs with zero or short BS Kit quantity received"
          source={ops.delivery_scope?.label}
          variant="critical" icon={<AlertTriangle size={18} />}
        />
        <Kpi
          label="Egg Indent Received"
          value={pct(k.eggs_received_pct)}
          sub={`${month} · BS Kits: ${pct(k.bskit_received_pct)} of indent received`}
          source="Egg and BS Kit inventory logs"
          variant="info" icon={<Package size={18} />}
        />
        <Kpi
          label="AWC Locations to Check"
          value={fmt(k.awcs_location_to_check)}
          sub={`of ${fmt(k.awcs)} AWCs: no GPS point, or far from the rest of the sector`}
          source="AWC master"
          variant="yellow" icon={<MapPin size={18} />}
        />
      </div>

      {/* District receipt + alerts */}
      <div className="grid-col-7-5" style={{ marginBottom: 20 }}>
        <Card
          title="Districts Receiving the Least of Their Egg Indent"
          subtitle={`${month}: share of the egg indent not confirmed received at the AWCs (10 lowest districts)`}
          source="Egg inventory log"
        >
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={lowest.map(d => ({ ...d, short_pct: shortPct(d) }))} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" horizontal={false} />
              <XAxis type="number" unit="%" tick={{ fontSize: 11 }} />
              <YAxis dataKey="district" type="category" tick={{ fontSize: 10 }} width={150} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }}
                formatter={(v, _n, p) => [`${v}% not received (${fmt(p.payload.eggs_received)} of ${fmt(p.payload.eggs_indent)} eggs)`, 'Egg indent']} />
              <Bar dataKey="short_pct" radius={[0, 4, 4, 0]}>
                {lowest.map((d) => <Cell key={d.district} fill={RISK_COLOR[riskLevel(shortPct(d))]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <RiskLegend labels={{ low: 'Under 10% short', medium: '10–25%', high: '25–40%', critical: '40%+' }} />
        </Card>

        <Card title="Active Alerts" subtitle="From the department's delivery records and AWW phone reports" bodyStyle={{ maxHeight: 340, overflowY: 'auto' }}>
          {(ops.alerts || []).length === 0 ? (
            <div className="empty-state"><p>No active alerts</p></div>
          ) : (
            <div className="alert-list">
              {ops.alerts.map((a, i) => (
                <div key={i} className={`alert-item ${a.severity?.toLowerCase() === 'critical' ? 'critical' : a.severity?.toLowerCase() === 'high' ? 'high' : 'medium'}`}>
                  <div className="alert-dot" />
                  <div>
                    <div className="alert-type">{a.type?.replace(/_/g, ' ')}</div>
                    <div className="alert-msg">{a.message}</div>
                    <div style={{ fontSize: 10, color: '#94A3B8', marginTop: 2 }}>{a.source}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {notLoaded.length > 0 && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-body" style={{ display: 'flex', gap: 10, color: '#475569', fontSize: 13 }}>
            <Info size={16} style={{ flexShrink: 0, marginTop: 2, color: '#0284C7' }} />
            <div>
              <strong>No department data yet</strong> for: {notLoaded.join('; ')}.
              {(ops.not_available || []).length > 0 && (
                <> Also not shared yet: {ops.not_available.map(n => n.item).join(', ')}.</>
              )}
            </div>
          </div>
        </div>
      )}

      {/* District table */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header">
          <div>
            <div className="card-title">District Overview</div>
            <div className="card-subtitle">All {districts.length} districts, {month}. Share of indent confirmed received at the AWCs, lowest egg receipt first.</div>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>District</th>
                <th>AWCs</th>
                <th>Eggs Received</th>
                <th>Egg Deliveries Unconfirmed</th>
                <th>BS Kits Received</th>
                <th>Locations to Check</th>
              </tr>
            </thead>
            <tbody>
              {districts.map((d) => (
                <tr key={d.district}>
                  <td style={{ fontWeight: 600 }}><MapPin size={12} style={{ marginRight: 5, color: '#F5A800' }} />{d.district}</td>
                  <td>{fmt(d.awcs)}</td>
                  <td>
                    <div className="risk-bar-wrap">
                      <div className="risk-bar-bg">
                        <div className={`risk-bar-fill ${riskLevel(shortPct(d))}`} style={{ width: `${d.eggs_received_pct ?? 0}%` }} />
                      </div>
                      <span style={{ fontSize: 11, color: '#6B7280', minWidth: 36 }}>{pct(d.eggs_received_pct)}</span>
                    </div>
                  </td>
                  <td>{fmt(d.eggs_unconfirmed)}</td>
                  <td>{pct(d.bskit_received_pct)}</td>
                  <td>{fmt(d.awcs_location_to_check)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

    </div>
  )
}
