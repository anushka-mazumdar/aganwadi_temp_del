import { useCallback, useEffect, useMemo, useState } from 'react'
import { MapContainer, TileLayer, CircleMarker, Polyline, Popup, useMap } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import { MapPin, LocateFixed, CheckCircle, AlertTriangle, RefreshCw, Send } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

const fmt = (n) => (n == null ? '--' : Math.round(n).toLocaleString('en-IN'))
const STATUS = {
  ACCEPTED_CONFIRMED: { label: 'Confirmed', cls: 'badge-low' },
  ACCEPTED_CORRECTED: { label: 'Corrected', cls: 'badge-blue' },
  SUPERVISOR_CHECK: { label: 'Supervisor check', cls: 'badge-high' },
  RETAKE: { label: 'Retake', cls: 'badge-medium' },
}

// [lat, lon] of an AWC's recorded point, or null when the AWC master has none.
const pt = (a) => (a && a.lat != null && a.lon != null ? [a.lat, a.lon] : null)

function Fit({ points }) {
  const map = useMap()
  useEffect(() => {
    const valid = points.filter(Boolean)
    if (valid.length === 1) map.setView(valid[0], 13)
    else if (valid.length > 1) map.fitBounds(valid, { padding: [40, 40], maxZoom: 14 })
  }, [map, points])
  return null
}

export default function LocationCheck() {
  const [summary, setSummary] = useState(null)
  const [queue, setQueue] = useState(null)
  const [district, setDistrict] = useState('Alluri Sitharama Raju')
  const [awcId, setAwcId] = useState('')
  const [manual, setManual] = useState({ lat: '', lon: '' })
  const [result, setResult] = useState(null)
  const [reports, setReports] = useState([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(() => {
    Promise.all([api.getLocationSummary(), api.getLocationQueue({ district, limit: 100 }), api.getLocationReports()])
      .then(([s, q, r]) => { setSummary(s); setQueue(q); setReports(r.reports || []); setError('') })
      .catch(e => setError(e.message || 'Could not load location data'))
  }, [district])
  useEffect(() => { refresh() }, [refresh])

  const awc = (queue?.awcs || []).find(a => a.awc_id === awcId) || queue?.awcs?.[0]

  const send = async (lat, lon, accuracy_m, channel = 'whatsapp') => {
    if (!awc) return
    setBusy(true)
    setError('')
    try {
      const res = await api.reportLocation({ awc_id: awc.awc_id, lat, lon, accuracy_m, channel })
      setResult({ ...res, awc_name: awc.awc_name, awc_id: awc.awc_id, sent: [lat, lon], recordedPoint: pt(awc) })
      if (res.stored) refresh()
    } catch (e) {
      setError(e.message || 'Could not send location')
    } finally {
      setBusy(false)
    }
  }

  const useDeviceGps = () => {
    if (!navigator.geolocation) return setError('This browser cannot share location.')
    setBusy(true)
    navigator.geolocation.getCurrentPosition(
      pos => { setBusy(false); send(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 'web') },
      err => { setBusy(false); setError(`Location not shared: ${err.message}`) },
      { enableHighAccuracy: true, timeout: 15000 }
    )
  }

  const mapPoints = useMemo(() => {
    if (result) return [result.recordedPoint, result.sent]
    return [pt(awc)]
  }, [result, awc])

  return (
    <div>
      <PageHeader
        title="Location Check"
        subtitle="Anganwadi workers confirm their centre's location once, so maps, routes and hub plans use the right point"
        tag="GPS CLEAN-UP"
      />
      {error && <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13 }}>{error}</div>}

      {summary && (
        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))' }}>
          <div className="kpi-card warning"><div className="kpi-label">Need a Location Check</div><div className="kpi-value">{fmt(summary.awcs_needing_check)}</div>
            <div className="kpi-sub">No GPS point, or far from the rest of its sector</div><div className="kpi-icon warning"><MapPin size={18} /></div></div>
          <div className="kpi-card success"><div className="kpi-label">Fixed by AWWs</div><div className="kpi-value">{fmt(summary.fixed)}</div>
            <div className="kpi-sub">{summary.confirmed} confirmed · {summary.corrected} corrected</div><div className="kpi-icon success"><CheckCircle size={18} /></div></div>
          <div className="kpi-card critical"><div className="kpi-label">Supervisor Check</div><div className="kpi-value">{fmt(summary.awaiting_supervisor)}</div>
            <div className="kpi-sub">Too far from the record</div><div className="kpi-icon critical"><AlertTriangle size={18} /></div></div>
          <div className="kpi-card info"><div className="kpi-label">Remaining</div><div className="kpi-value">{fmt(summary.remaining)}</div>
            <div className="kpi-sub">Hardest-to-reach first</div><div className="kpi-icon info"><RefreshCw size={18} /></div></div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 20, marginBottom: 20 }}>
        {/* Phone */}
        <div className="card">
          <div className="card-header"><div>
            <div className="card-title">AWW phone: share location</div>
            <div className="card-subtitle">Sent once, from the centre, with a one-tap link (WhatsApp location pin planned)</div>
          </div></div>
          <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', flex: 1, minWidth: 150 }}>District
                <select value={district} onChange={e => { setDistrict(e.target.value); setAwcId(''); setResult(null) }}
                  style={{ display: 'block', width: '100%', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}>
                  {(summary?.by_district || []).map(d => <option key={d.district} value={d.district}>{d.district} ({fmt(d.awcs_to_check)})</option>)}
                </select>
              </label>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#475569', flex: 2, minWidth: 180 }}>Anganwadi centre
                <select value={awc?.awc_id || ''} onChange={e => { setAwcId(e.target.value); setResult(null) }}
                  style={{ display: 'block', width: '100%', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}>
                  {(queue?.awcs || []).map(a => <option key={a.awc_id} value={a.awc_id}>{a.awc_name} ({a.awc_id}) · {a.reason}</option>)}
                </select>
              </label>
            </div>

            {awc && (
              <div style={{ background: '#ECFCCB', borderRadius: 10, padding: 12, fontSize: 13, fontFamily: '"Noto Sans Telugu", system-ui, sans-serif' }}>
                <div style={{ fontWeight: 700 }}>{queue.prompt_te}</div>
                <div style={{ fontSize: 11, color: '#3F6212', marginTop: 4 }}>{queue.prompt_en}</div>
                <div style={{ fontSize: 11, color: '#3F6212', marginTop: 6 }}>
                  {awc.awc_name} · {awc.project}{awc.children != null ? ` · ${awc.children} children` : ''} · {awc.reason}{awc.layers_apart_km ? ` (${awc.layers_apart_km} km apart)` : ''}
                </div>
              </div>
            )}

            <button className="btn btn-primary" disabled={!awc || busy} onClick={useDeviceGps} style={{ justifyContent: 'center' }}>
              <LocateFixed size={14} style={{ marginRight: 6 }} /> Share this phone's location
            </button>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              {['lat', 'lon'].map(k => (
                <label key={k} style={{ fontSize: 12, fontWeight: 600, color: '#475569', flex: 1, minWidth: 110 }}>{k === 'lat' ? 'Latitude' : 'Longitude'}
                  <input type="number" step="any" value={manual[k]} onChange={e => setManual(m => ({ ...m, [k]: e.target.value }))}
                    style={{ display: 'block', width: '100%', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }} />
                </label>
              ))}
              <button className="btn btn-outline" disabled={!awc || busy || manual.lat === '' || manual.lon === ''}
                onClick={() => send(Number(manual.lat), Number(manual.lon), null, 'web')} style={{ padding: '8px 12px', fontSize: 12 }}>
                <Send size={13} style={{ marginRight: 6 }} /> Send
              </button>
            </div>

            {result && (
              <div style={{ borderRadius: 10, border: '1px solid #E2E8F0', padding: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#0F172A' }}>Last report: {result.awc_name} ({result.awc_id})</span>
                  <span className={`badge ${STATUS[result.status].cls}`}>{STATUS[result.status].label}</span>
                </div>
                <div style={{ fontWeight: 700, marginTop: 6, fontFamily: '"Noto Sans Telugu", system-ui, sans-serif' }}>{result.message_te}</div>
                <div style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>{result.message}</div>
              </div>
            )}
          </div>
        </div>

        {/* Map */}
        <div className="card">
          <div className="card-header"><div>
            <div className="card-title">Recorded vs reported location</div>
            <div className="card-subtitle"><span style={{ color: '#DC2626', fontWeight: 700 }}>●</span> recorded &nbsp; <span style={{ color: '#16A34A', fontWeight: 700 }}>●</span> reported by AWW</div>
          </div></div>
          <div style={{ height: 420 }}>
            <MapContainer center={[17.5, 82]} zoom={8} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
              <TileLayer attribution='&copy; <a href="https://osm.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
              <Fit points={mapPoints} />
              {mapPoints[0] && (
                <CircleMarker center={mapPoints[0]} radius={8} pathOptions={{ color: '#DC2626', fillColor: '#DC2626', fillOpacity: 0.6 }}>
                  <Popup>Recorded location{awc ? `: ${awc.awc_name}` : ''}</Popup>
                </CircleMarker>
              )}
              {mapPoints[1] && (
                <>
                  <CircleMarker center={mapPoints[1]} radius={8} pathOptions={{ color: '#16A34A', fillColor: '#16A34A', fillOpacity: 0.7 }}>
                    <Popup>Reported by AWW</Popup>
                  </CircleMarker>
                  {mapPoints[0] && <Polyline positions={mapPoints} pathOptions={{ color: '#475569', dashArray: '6 6', weight: 2 }} />}
                </>
              )}
            </MapContainer>
          </div>
        </div>
      </div>

      {/* Queue */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><div>
          <div className="card-title">Ask these centres first ({district})</div>
          <div className="card-subtitle">{fmt(queue?.count)} centres to check. Centres with no GPS point first, then those farthest from their sector.</div>
        </div></div>
        <div style={{ overflowX: 'auto', maxHeight: 380, overflowY: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>AWC</th><th>Project</th><th>Reason</th><th>Children</th><th>Reach score</th></tr></thead>
            <tbody>
              {(queue?.awcs || []).slice(0, 50).map(a => (
                <tr key={a.awc_id} onClick={() => { setAwcId(a.awc_id); setResult(null) }} style={{ cursor: 'pointer', background: a.awc_id === awc?.awc_id ? '#FFFBEB' : undefined }}>
                  <td style={{ fontWeight: 600 }}>{a.awc_name}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{a.awc_id}</div></td>
                  <td>{a.project}</td>
                  <td style={{ fontSize: 12 }}>{a.reason}{a.layers_apart_km ? ` (${a.layers_apart_km} km)` : ''}</td>
                  <td>{a.children ?? '—'}</td>
                  <td>{a.reach_score ?? '--'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Reports */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><div>
          <div className="card-title">Location reports</div>
          <div className="card-subtitle">Accepted locations are used immediately by the hard-to-reach score, hub plan and maps</div>
        </div></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Time</th><th>AWC</th><th>District</th><th>Distance from record</th><th>Accuracy</th><th>Result</th></tr></thead>
            <tbody>
              {reports.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: 20, color: '#9CA3AF' }}>No reports yet</td></tr>
              ) : reports.map(r => (
                <tr key={r.id}>
                  <td style={{ fontSize: 12 }}>{new Date(r.reported_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                  <td style={{ fontWeight: 600 }}>{r.awc_name} <span style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{r.awc_id}</span></td>
                  <td>{r.district}</td>
                  <td>{r.km_from_recorded == null ? '--' : `${r.km_from_recorded} km`}</td>
                  <td>{r.accuracy_m == null ? '--' : `${Math.round(r.accuracy_m)} m`}</td>
                  <td><span className={`badge ${STATUS[r.status].cls}`}>{STATUS[r.status].label}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
