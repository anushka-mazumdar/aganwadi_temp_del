import { useCallback, useEffect, useMemo, useState } from 'react'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from 'recharts'
import { MapContainer, TileLayer, CircleMarker, Popup, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { Mountain, Baby, Warehouse, CloudRain, AlertTriangle, Info, MapPin } from 'lucide-react'
import { api } from '../services/api'
import NoDepartmentData from '../components/NoDepartmentData'
import PageHeader from '../components/PageHeader'
import { RISK_RAMP } from '../constants/chartColors'
import RiskLegend from '../components/RiskLegend'

const fmt = (n) => (n == null ? '--' : Math.round(n).toLocaleString('en-IN'))
const TIER_COLOR = { VERY_HARD: RISK_RAMP.critical, HARD: RISK_RAMP.medium, NORMAL: RISK_RAMP.low }
const FACTOR_LABEL = {
  agency_area: 'Tribal agency area',
  distance_from_mandal_centre: 'Far from mandal centre',
  small_centre: 'Small centre',
  no_electricity: 'No electricity',
}
const FACTOR_COLOR = { agency_area: '#7C3AED', distance_from_mandal_centre: '#0284C7', small_centre: '#F59E0B', no_electricity: '#64748B' }
const STORE_LABEL = {
  at_awc: ['Stock at the AWC', 'Own building with compound wall'],
  at_hub: ['Stock at a nearby safe AWC', 'Within 15 km, same ICDS project'],
  project_godown: ['Stock at the project godown', 'No safe AWC within 15 km'],
  verify_location: ['Verify GPS location first', 'Coordinates unreliable'],
}

function Kpi({ label, value, sub, variant, icon }) {
  return (
    <div className={`kpi-card ${variant}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
      <div className={`kpi-icon ${variant}`}>{icon}</div>
    </div>
  )
}

function Breakdown({ parts }) {
  return (
    <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: '#E2E8F0', width: 120 }}
      title={Object.entries(parts).map(([k, v]) => `${FACTOR_LABEL[k]}: ${v}`).join('\n')}>
      {Object.entries(parts).map(([k, v]) => <div key={k} style={{ width: `${v}%`, background: FACTOR_COLOR[k] }} />)}
    </div>
  )
}

function FitBounds({ points }) {
  const map = useMap()
  useEffect(() => {
    if (points.length) map.fitBounds(points.map(p => [p.lat, p.lon]), { padding: [20, 20] })
  }, [map, points])
  return null
}

function Select({ label, value, onChange, options }) {
  return (
    <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
      {label}
      <select value={value} onChange={e => onChange(e.target.value)}
        style={{ display: 'block', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, minWidth: 170 }}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  )
}

export default function Reachability() {
  const [summary, setSummary] = useState(null)
  const [validation, setValidation] = useState(null)
  const [plan, setPlan] = useState(null)
  const [season, setSeason] = useState('southwest_monsoon')
  const [months, setMonths] = useState('2')
  const [tier, setTier] = useState('HARD')
  const [district, setDistrict] = useState('Alluri Sitharama Raju')
  const [awcs, setAwcs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    Promise.all([api.getReachabilitySummary(), api.getReachabilityValidation()])
      .then(([s, v]) => { setSummary(s); setValidation(v) })
      .catch(e => setError(e.message || 'Could not load reachability data'))
      .finally(() => setLoading(false))
  }, [])

  const fetchPlan = useCallback(() => {
    api.getPrepositionPlan({ season, months, min_tier: tier })
      .then(setPlan)
      .catch(e => setError(e.message || 'Could not build the plan'))
  }, [season, months, tier])
  useEffect(() => { fetchPlan() }, [fetchPlan])

  useEffect(() => {
    api.getHardToReachAwcs(district, 300)
      .then(d => setAwcs(d.awcs || []))
      .catch(e => setError(e.message || 'Could not load AWCs'))
  }, [district])

  const mapPoints = useMemo(() => awcs.filter(a => a.geo_confidence !== 'low' && a.lat && a.lon), [awcs])
  // Stable reference so the chart does not re-animate on every planner change.
  const districtChart = useMemo(
    () => (summary?.by_district || []).filter(d => d.hard_to_reach_pct > 0).slice(0, 12),
    [summary]
  )

  if (loading) {
    return (
      <div className="empty-state">
        <div className="loading-spinner" style={{ width: 32, height: 32, margin: '0 auto' }} />
        <p style={{ marginTop: 16 }}>Scoring every Anganwadi centre...</p>
      </div>
    )
  }

  if (summary?.available === false) {
    return (
      <div>
        <PageHeader
          title="Hard-to-Reach AWCs & Monsoon Plan"
          subtitle="Find the centres supplies fail to reach, and stock them before the rains cut them off"
          tag="REACHABILITY"
        />
        <NoDepartmentData reason={summary.reason}
          needs="distance from the mandal centre, beneficiary counts, electricity and building type for each AWC" />
      </div>
    )
  }

  const t = summary?.totals
  const s = validation?.spearman_with_cag_shortfall
  const pt = plan?.totals

  return (
    <div>
      <PageHeader
        title="Hard-to-Reach AWCs & Monsoon Plan"
        subtitle="Find the centres supplies fail to reach, and stock them before the rains cut them off"
        tag="REACHABILITY"
      />

      {error && <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13 }}>{error}</div>}

      {/* Why a new score */}
      {validation && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-header"><div>
            <div className="card-title">Why a new score</div>
            <div className="card-subtitle">How well each score matches the real milk shortfalls the CAG found in {validation.n_projects} audited ICDS projects (1 = perfect match)</div>
          </div></div>
          <div className="card-body">
            {[['Reachability score (new)', s.reachability_score, '#16A34A'], ['Bottleneck score (old)', s.old_bottleneck_score, '#94A3B8']].map(([label, v, color]) => (
              <div key={label} style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 }}>
                <div style={{ width: 190, fontSize: 13, fontWeight: 600 }}>{label}</div>
                <div style={{ flex: 1, background: '#F1F5F9', borderRadius: 6, height: 18, maxWidth: 420 }}>
                  <div style={{ width: `${Math.max(0, v) * 100}%`, background: color, height: '100%', borderRadius: 6, minWidth: 4 }} />
                </div>
                <div style={{ fontWeight: 800, width: 40 }}>{v.toFixed(2)}</div>
              </div>
            ))}
            <div style={{ fontSize: 12, color: '#475569', marginTop: 8 }}>
              The old score (demand × building condition) has no remoteness in it, so it rated tribal projects like Hukumpeta (60% of milk never arrived) as low risk.
              The new score uses: {Object.entries(summary.weights).map(([k, w]) => `${FACTOR_LABEL[k]} (${w})`).join(', ')}.
            </div>
            <div style={{ display: 'flex', gap: 6, fontSize: 11, color: '#92400E', marginTop: 8 }}>
              <Info size={12} style={{ flexShrink: 0, marginTop: 1 }} /> {validation.caveat} The tribal-area flag is set per district, so it cannot see remote pockets in other districts (for example Bheemunipatnam).
            </div>
          </div>
        </div>
      )}

      {t && (
        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
          <Kpi label="Very Hard to Reach" value={fmt(t.very_hard)} sub="Score 70+" variant="critical" icon={<Mountain size={18} />} />
          <Kpi label="Hard to Reach" value={fmt(t.hard)} sub="Score 50–70" variant="warning" icon={<Mountain size={18} />} />
          <Kpi label="Children Served" value={fmt(t.children_at_hard_to_reach)} sub={`and ${fmt(t.women_at_hard_to_reach)} women at these AWCs`} variant="info" icon={<Baby size={18} />} />
          <Kpi label="With Safe Storage" value={fmt(t.hard_to_reach_with_safe_storage)} sub="Can hold stock on site" variant="yellow" icon={<Warehouse size={18} />} />
        </div>
      )}

      {/* District chart */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><div>
          <div className="card-title">Share of AWCs hard to reach, by district</div>
          <div className="card-subtitle">Districts with any hard-to-reach centres</div>
        </div></div>
        <div className="card-body">
          <ResponsiveContainer width="100%" height={Math.max(160, districtChart.length * 30)}>
            <BarChart data={districtChart} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" horizontal={false} />
              <XAxis type="number" domain={[0, 100]} unit="%" tick={{ fontSize: 11 }} />
              <YAxis dataKey="district" type="category" width={160} tick={{ fontSize: 11 }} interval={0} />
              <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }}
                formatter={(v, _n, p) => [`${v}% (${fmt(p.payload.very_hard)} very hard, ${fmt(p.payload.hard)} hard)`, 'Hard to reach']} />
              <Bar dataKey="hard_to_reach_pct" radius={[0, 4, 4, 0]}>
                {districtChart.map(d => <Cell key={d.district} fill={d.hard_to_reach_pct > 50 ? RISK_RAMP.critical : d.hard_to_reach_pct > 10 ? RISK_RAMP.high : RISK_RAMP.medium} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <RiskLegend levels={['medium', 'high', 'critical']} labels={{ medium: 'Up to 10% of AWCs', high: '10–50%', critical: 'Over 50%' }} />
        </div>
      </div>

      {/* Planner */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="card-title"><CloudRain size={16} style={{ marginRight: 6, verticalAlign: -2, color: '#0284C7' }} />Pre-positioning plan</div>
            <div className="card-subtitle">How much stock to place, and where, before the season{plan ? `: stock by ${plan.season.stock_by}` : ''}</div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <Select label="Season" value={season} onChange={setSeason}
              options={[['southwest_monsoon', 'Southwest monsoon (Jun–Sep)'], ['northeast_monsoon', 'NE monsoon & cyclones (Oct–Dec)']]} />
            <Select label="Months of stock" value={months} onChange={setMonths} options={[['1', '1 month'], ['2', '2 months'], ['3', '3 months']]} />
            <Select label="Include" value={tier} onChange={setTier} options={[['HARD', 'Hard + very hard'], ['VERY_HARD', 'Very hard only']]} />
          </div>
        </div>
        {plan && (
          <div className="card-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 14 }}>
              {[['AWCs', fmt(pt.awcs)], ['Children', fmt(pt.children)], ['Stock to place', `${fmt(pt.stock_tonnes)} t`], ['Hub AWCs needed', fmt(pt.hubs_needed)]].map(([l, v]) => (
                <div key={l} style={{ background: '#F8FAFC', borderRadius: 10, padding: 12 }}>
                  <div style={{ fontSize: 11, color: '#64748B', fontWeight: 700, textTransform: 'uppercase' }}>{l}</div>
                  <div style={{ fontSize: 22, fontWeight: 800, color: '#0F172A' }}>{v}</div>
                </div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 14 }}>
              {[['at_awc', pt.store_at_awc], ['at_hub', pt.store_at_hub], ['project_godown', pt.store_at_project_godown], ['verify_location', pt.verify_location_first]].map(([k, v]) => (
                <div key={k} style={{ border: '1px solid #E2E8F0', borderRadius: 10, padding: 10 }}>
                  <div style={{ fontSize: 20, fontWeight: 800 }}>{fmt(v)} <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>AWCs</span></div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>{STORE_LABEL[k][0]}</div>
                  <div style={{ fontSize: 11, color: '#64748B' }}>{STORE_LABEL[k][1]}</div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 6, fontSize: 12, color: '#475569', marginBottom: 14 }}>
              <AlertTriangle size={13} style={{ flexShrink: 0, marginTop: 1, color: '#B45309' }} /> {plan.evidence.note}
            </div>

            <div style={{ overflowX: 'auto', maxHeight: 420, overflowY: 'auto' }}>
              <table className="data-table">
                <thead><tr><th>ICDS project</th><th>District</th><th>AWCs</th><th>Children</th><th>Stock (t)</th><th>At AWC</th><th>At hub</th><th>Godown</th><th>Verify GPS</th><th>Avg hub distance</th></tr></thead>
                <tbody>
                  {plan.by_project.map(p => (
                    <tr key={p.project}>
                      <td style={{ fontWeight: 600 }}>{p.project}</td>
                      <td>{p.district}</td>
                      <td>{fmt(p.awcs)}</td>
                      <td>{fmt(p.children)}</td>
                      <td style={{ fontWeight: 700 }}>{p.stock_tonnes}</td>
                      <td>{p.at_awc}</td>
                      <td>{p.at_hub} <span style={{ fontSize: 11, color: '#94A3B8' }}>via {p.hubs}</span></td>
                      <td>{p.project_godown}</td>
                      <td>{p.verify_location}</td>
                      <td>{p.avg_hub_km == null ? '--' : `${p.avg_hub_km} km`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 8 }}>{plan.method}</div>
          </div>
        )}
      </div>

      {/* District drill-down */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="card-title"><MapPin size={16} style={{ marginRight: 6, verticalAlign: -2, color: '#F5A800' }} />Hardest-to-reach AWCs in a district</div>
            <div className="card-subtitle">Top 300 by score. AWCs with unreliable GPS are listed but not mapped.</div>
          </div>
          <Select label="District" value={district} onChange={setDistrict}
            options={(summary?.by_district || []).map(d => [d.district, `${d.district} (${d.hard_to_reach_pct}%)`])} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 0 }}>
          <div style={{ height: 460 }}>
            <MapContainer center={[17.5, 81.5]} zoom={8} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
              <TileLayer attribution='&copy; <a href="https://osm.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <FitBounds points={mapPoints} />
              {mapPoints.map(a => (
                <CircleMarker key={a.awc_id} center={[a.lat, a.lon]} radius={5}
                  pathOptions={{ color: TIER_COLOR[a.tier], fillColor: TIER_COLOR[a.tier], fillOpacity: 0.7, weight: 1 }}>
                  <Popup>
                    <b>{a.awc_name}</b> ({a.awc_id})<br />
                    {a.project} · score {a.reach_score} ({a.tier_label})<br />
                    {a.children} children, {a.women} women<br />
                    {a.distance_km_used.toFixed(1)} km from mandal centre · {a.storage_safe ? 'safe storage' : 'no safe storage'}
                  </Popup>
                </CircleMarker>
              ))}
            </MapContainer>
          </div>
          <div style={{ overflowX: 'auto', maxHeight: 460, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr><th>AWC</th><th>Score</th><th>Why</th><th>Children</th></tr></thead>
              <tbody>
                {awcs.map(a => (
                  <tr key={a.awc_id}>
                    <td style={{ fontWeight: 600 }}>{a.awc_name}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{a.awc_id} · {a.project}{a.geo_confidence === 'low' ? ' · GPS unreliable' : ''}</div></td>
                    <td><span className="badge" style={{ background: TIER_COLOR[a.tier], color: '#fff' }}>{a.reach_score}</span></td>
                    <td><Breakdown parts={a.score_breakdown} /></td>
                    <td>{a.children}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div style={{ padding: '10px 16px 0' }}>
          <RiskLegend levels={['low', 'medium', 'critical']} labels={{ low: 'Map: normal access', medium: 'Hard to reach', critical: 'Very hard to reach' }} />
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, padding: '10px 16px', fontSize: 11, color: '#475569' }}>
          {Object.entries(FACTOR_LABEL).map(([k, l]) => (
            <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 10, height: 10, borderRadius: 2, background: FACTOR_COLOR[k] }} />{l}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
