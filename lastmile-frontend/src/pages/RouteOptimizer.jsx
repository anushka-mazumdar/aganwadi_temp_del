import { useEffect, useMemo, useState } from 'react'
import { Navigation, Route, Clock, Package, Truck, MapPin } from 'lucide-react'
import { MapContainer, TileLayer, Marker, Popup, Polyline, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

const fmt = (v) => (v == null ? '--' : Number(v).toLocaleString('en-IN'))
const WEATHER = ['Clear', 'Rain', 'Heavy Rain', 'Flood']
const COMMODITIES = ['Eggs', 'BS Kit']

// Numbered stop markers drawn with plain HTML, so no marker images are needed.
const stopIcon = (n, low) => L.divIcon({
  className: '',
  html: `<div style="background:${low ? '#D97706' : '#2563EB'};color:#fff;border:2px solid #fff;border-radius:50%;width:24px;height:24px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;box-shadow:0 1px 3px rgba(0,0,0,.4)">${n}</div>`,
  iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -12],
})
const startIcon = L.divIcon({
  className: '',
  html: '<div style="background:#111827;color:#fff;border:2px solid #fff;border-radius:4px;padding:2px 6px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 1px 3px rgba(0,0,0,.4)">Start</div>',
  iconSize: [40, 20], iconAnchor: [20, 10], popupAnchor: [0, -10],
})

// Leaflet reads the map centre only once; move the view when a new route is drawn.
function FitToRoute({ points }) {
  const map = useMap()
  const key = JSON.stringify(points)
  useEffect(() => {
    if (points.length === 1) map.setView(points[0], 13)
    else if (points.length > 1) map.fitBounds(points, { padding: [30, 30], maxZoom: 15 })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

export default function RouteOptimizer() {
  const [areas, setAreas] = useState([])
  const [areasError, setAreasError] = useState('')
  const [form, setForm] = useState({ district: '', sector_id: '', commodity: 'Eggs', weather_condition: 'Clear' })
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.getRouteDistricts()
      .then(d => {
        setAreas(d || [])
        if (d?.length) setForm(f => ({ ...f, district: d[0].district, sector_id: d[0].sectors[0]?.sector_id || '' }))
      })
      .catch(e => setAreasError(e.message || 'Could not load districts.'))
  }, [])

  const sectors = useMemo(() => areas.find(a => a.district === form.district)?.sectors || [], [areas, form.district])

  const submit = async (e) => {
    e.preventDefault()
    if (!form.sector_id) return
    setLoading(true)
    setError('')
    try {
      setResult(await api.optimiseRoute({
        sector_id: form.sector_id, commodity: form.commodity, weather_condition: form.weather_condition,
      }))
    } catch (err) {
      setResult(null)
      setError(err.message || 'Could not plan the route.')
    } finally {
      setLoading(false)
    }
  }

  const stops = useMemo(() => result?.optimised_route || [], [result])
  const points = useMemo(() => {
    if (!result) return []
    return [[result.start.lat, result.start.lon], ...stops.map(s => [s.lat, s.lon])]
  }, [result, stops])

  return (
    <div>
      <PageHeader
        title="Route Planner"
        subtitle="A short visiting order through one sector's Anganwadi centres, with the supplier, driver and vehicle from the department's supplier file"
        tag="ROUTES"
      />

      <div className="card" style={{ marginBottom: 20 }}>
        <form className="card-body" onSubmit={submit}
          style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, alignItems: 'end' }}>
          <div className="form-group">
            <label className="form-label">District</label>
            <select className="form-control" value={form.district}
              onChange={e => {
                const d = e.target.value
                const first = areas.find(a => a.district === d)?.sectors[0]?.sector_id || ''
                setForm({ ...form, district: d, sector_id: first })
              }}>
              {areas.map(a => <option key={a.district}>{a.district}</option>)}
            </select>
          </div>
          <div className="form-group" style={{ gridColumn: 'span 2' }}>
            <label className="form-label">Sector</label>
            <select className="form-control" value={form.sector_id} onChange={e => setForm({ ...form, sector_id: e.target.value })}>
              {sectors.map(s => (
                <option key={s.sector_id} value={s.sector_id}>{s.sector} · {s.project} project · {s.awcs} AWCs</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Commodity</label>
            <select className="form-control" value={form.commodity} onChange={e => setForm({ ...form, commodity: e.target.value })}>
              {COMMODITIES.map(c => <option key={c}>{c}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label">Weather</label>
            <select className="form-control" value={form.weather_condition} onChange={e => setForm({ ...form, weather_condition: e.target.value })}>
              {WEATHER.map(w => <option key={w}>{w}</option>)}
            </select>
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading || !form.sector_id}>
            <Navigation size={14} /> {loading ? 'Planning...' : 'Plan route'}
          </button>
          {areasError && <div style={{ fontSize: 12, color: '#B91C1C' }}>{areasError}</div>}
        </form>
      </div>

      {error && <div className="result-box error-box" style={{ marginBottom: 16 }}>{error}</div>}

      {loading && !result ? (
        <div className="empty-state"><span className="loading-spinner" /></div>
      ) : !result ? (
        <div className="card"><div className="card-body empty-state">
          Choose a district and sector, then plan the route.
        </div></div>
      ) : (
        <>
          <div className="kpi-grid" style={{ marginBottom: 20 }}>
            <div className="kpi-card success">
              <div className="kpi-icon green"><Route size={18} /></div>
              <div className="kpi-label">Planned route</div>
              <div className="kpi-value">{fmt(result.total_distance_km)} km</div>
              <div className="kpi-sub">{stops.length} stops from the sector centre</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-icon blue"><MapPin size={18} /></div>
              <div className="kpi-label">In AWC-code order</div>
              <div className="kpi-value">{fmt(result.awc_order_distance_km)} km</div>
              <div className="kpi-sub">{fmt(result.distance_saved_km)} km saved by the planned order</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-icon yellow"><Clock size={18} /></div>
              <div className="kpi-label">Estimated time</div>
              <div className="kpi-value">{result.estimated_hours} h</div>
              <div className="kpi-sub">{result.weather_condition}{result.weather_factor !== 1 ? ` · driving time x ${result.weather_factor}` : ''}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-icon orange"><Package size={18} /></div>
              <div className="kpi-label">Load</div>
              <div className="kpi-value">{fmt(result.total_load)}</div>
              <div className="kpi-sub">{result.unit}{result.load_month ? ` · as dispatched in ${result.load_month}` : ''}</div>
            </div>
          </div>

          <div className="result-box" style={{ marginBottom: 20, fontSize: 13, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <Truck size={16} />
            {result.supplier ? (
              <span>
                <strong>{result.supplier.name}</strong> ({result.supplier.id}) · driver {result.supplier.driver || 'not recorded'} ·
                vehicle {result.supplier.vehicle || 'not recorded'}
              </span>
            ) : (
              <span>No supplier on record for {result.commodity} in this sector.</span>
            )}
            <span style={{ color: '#6B7280' }}>· {result.sector}, {result.project} project, {result.district}</span>
          </div>

          <div className="grid-2" style={{ marginBottom: 20 }}>
            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">Map</div>
                  <div className="card-subtitle">Start = sector centre (the data has no depot or godown location)</div>
                </div>
              </div>
              <div style={{ height: 460 }}>
                <MapContainer center={points[0] || [16.5, 80.6]} zoom={12} style={{ height: '100%', width: '100%' }}>
                  <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" attribution="&copy; OpenStreetMap contributors" />
                  <FitToRoute points={points} />
                  <Polyline positions={points} pathOptions={{ color: '#2563EB', weight: 3, opacity: 0.8 }} />
                  <Marker position={[result.start.lat, result.start.lon]} icon={startIcon}>
                    <Popup>{result.start.label}</Popup>
                  </Marker>
                  {stops.map(s => (
                    <Marker key={s.id} position={[s.lat, s.lon]} icon={stopIcon(s.order, s.geo_confidence === 'low')}>
                      <Popup>
                        <strong>{s.order}. {s.name}</strong><br />
                        AWC {s.id}<br />
                        {fmt(s.load)} {result.unit} · {s.cumulative_km} km from start
                        {s.geo_confidence === 'low' && <><br />Location not reliable: check on the ground</>}
                      </Popup>
                    </Marker>
                  ))}
                </MapContainer>
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <div className="card-title">Stops in order</div>
                  <div className="card-subtitle">Road km estimated from straight-line distance</div>
                </div>
              </div>
              <div style={{ overflowX: 'auto', maxHeight: 460, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead>
                    <tr><th>#</th><th>AWC</th><th>Leg km</th><th>Cumulative km</th><th>Load ({result.unit})</th></tr>
                  </thead>
                  <tbody>
                    {stops.map(s => (
                      <tr key={s.id}>
                        <td>{s.order}</td>
                        <td>
                          <div style={{ fontWeight: 600, color: '#111827' }}>{s.name}</div>
                          <div style={{ fontSize: 11, color: s.geo_confidence === 'low' ? '#B45309' : '#6B7280' }}>
                            {s.id}{s.geo_confidence === 'low' ? ' · location not reliable' : ''}
                          </div>
                        </td>
                        <td>{s.leg_km}</td>
                        <td>{s.cumulative_km}</td>
                        <td>{fmt(s.load)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {result.centres_without_location.length > 0 && (
            <div className="result-box" style={{ marginBottom: 16, fontSize: 13 }}>
              <strong>{result.centres_without_location.length} centre{result.centres_without_location.length === 1 ? '' : 's'} not on the route</strong>{' '}
              because no location is on record:{' '}
              {result.centres_without_location.map(c => `${c.name} (${c.id})`).join(', ')}. Add them from Location Check.
            </div>
          )}

          <div style={{ fontSize: 12, color: '#6B7280' }}>Method: {result.method}</div>
        </>
      )}
    </div>
  )
}
