import { useEffect, useState } from 'react'
import { BrainCircuit, Target, Search, AlertTriangle, CheckCircle2, Truck } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'
import { RISK_RAMP } from '../constants/chartColors'
import { TRACKED_COMMODITIES } from '../constants/commodities'

const COMMODITIES = TRACKED_COMMODITIES
const LEVEL_COLOR = { High: RISK_RAMP.high, Medium: RISK_RAMP.medium, Low: '#15803D' }
const fmt = (n) => (n == null ? '--' : Number(n).toLocaleString('en-IN'))
const when = (t) => (t ? new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '--')

export default function DelayPrediction() {
  const [model, setModel] = useState(null)
  const [atRisk, setAtRisk] = useState(null)
  const [error, setError] = useState('')
  const [form, setForm] = useState({ awc_id: '', commodity: 'Eggs', vehicle: '', dispatch_time: '' })
  const [result, setResult] = useState(null)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    api.getSupplyModel().then(setModel).catch(e => setError(e.message))
    api.getSupplyMovements({ status: 'On Time', limit: 25 }).then(d => {
      setAtRisk(d)
      if (d.shipments[0]) setForm(f => ({ ...f, awc_id: f.awc_id || d.shipments[0].anganwadi_id }))
    }).catch(e => setError(e.message))
  }, [])

  const check = async (e) => {
    e.preventDefault()
    setChecking(true); setResult(null)
    try {
      const body = { awc_id: form.awc_id.trim(), commodity: form.commodity }
      if (form.vehicle.trim()) body.vehicle = form.vehicle.trim()
      if (form.dispatch_time) body.dispatch_time = form.dispatch_time
      setResult(await api.predictSupplyDelay(body))
    } catch (err) { setResult({ error: err.message }) } finally { setChecking(false) }
  }

  const vehicles = [...new Set((atRisk?.shipments || []).map(s => s.vehicle_id))]

  return (
    <div>
      <PageHeader
        title="Delay Prediction"
        subtitle="An AI model that learns from delivery history predicts which shipments will reach the Anganwadi Centre late, so officials can act before it happens"
        tag="AI"
      />
      {error && <div role="alert" style={{ marginBottom: 12, padding: '10px 14px', borderRadius: 10, background: '#FFF7ED', border: '1px solid #FED7AA', color: '#9A3412', fontSize: 13 }}>{error}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-header"><div>
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Target size={16} /> How it works</div>
          <div className="card-subtitle">
            The model learns from past deliveries in the department's records (commodity, supplier, vehicle, project, dispatch day, month and load size),
            is tested on the newest deliveries it has not seen, and retrains automatically whenever new data is uploaded.
          </div>
        </div></div>
        {model?.ready && (
          <div className="card-body">
            {model.top_late_factors?.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 6 }}>What most often makes a shipment late</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {model.top_late_factors.map((f, i) => (
                    <span key={i} style={{ fontSize: 12, padding: '4px 10px', borderRadius: 14, background: '#FFF7ED', color: '#9A3412', border: '1px solid #FED7AA' }}>
                      {f.factor}{f.value ? `: ${f.value}` : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-header"><div>
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><AlertTriangle size={16} /> On the way now, most likely to be late</div>
          <div className="card-subtitle">Shipments not yet due, ranked by predicted risk · {fmt(atRisk?.kpis?.high_delay_risk)} high risk of {fmt(atRisk?.total)} on the way</div>
        </div></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Shipment</th><th>To</th><th>Expected</th><th>Risk</th><th>Why</th></tr></thead>
            <tbody>
              {(atRisk?.shipments || []).map(s => (
                <tr key={s.shipment_id}>
                  <td><strong>{s.commodity}</strong><div style={{ fontSize: 11, color: '#94A3B8' }}>{s.shipment_id} · {s.vehicle_id}</div></td>
                  <td>{s.destination_name}<div style={{ fontSize: 11, color: '#94A3B8' }}>{s.icds_project} · {s.sector}</div></td>
                  <td style={{ fontSize: 12 }}>{when(s.expected_delivery)}<div style={{ color: '#94A3B8' }}>{s.current_stage}</div></td>
                  <td><span style={{ fontWeight: 800, color: LEVEL_COLOR[s.delay_risk_level] }}>{Math.round(s.delay_risk * 100)}%</span><div style={{ fontSize: 11, color: '#64748B' }}>{s.delay_risk_level}</div></td>
                  <td style={{ fontSize: 12, color: '#475569', maxWidth: 420 }}>{s.risk_reasons?.length ? s.risk_reasons.join(' · ') : 'No strong warning signs'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><div>
          <div className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><BrainCircuit size={16} /> Check a planned dispatch</div>
          <div className="card-subtitle">Before sending a vehicle: how likely is it to arrive late?</div>
        </div></div>
        <div className="card-body">
          <form onSubmit={check} style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>AWC code
              <input required value={form.awc_id} onChange={e => setForm({ ...form, awc_id: e.target.value })} className="form-control" style={{ display: 'block', marginTop: 4, width: 130 }} />
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Commodity
              <select value={form.commodity} onChange={e => setForm({ ...form, commodity: e.target.value })} className="form-control" style={{ display: 'block', marginTop: 4 }}>
                {COMMODITIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Vehicle (optional)
              <input list="vehicles" value={form.vehicle} onChange={e => setForm({ ...form, vehicle: e.target.value })} className="form-control" style={{ display: 'block', marginTop: 4, width: 140 }} placeholder="usual vehicle" />
              <datalist id="vehicles">{vehicles.map(v => <option key={v} value={v} />)}</datalist>
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Dispatch time (optional)
              <input type="datetime-local" value={form.dispatch_time} onChange={e => setForm({ ...form, dispatch_time: e.target.value })} className="form-control" style={{ display: 'block', marginTop: 4 }} />
            </label>
            <button className="btn btn-primary" disabled={checking}><Search size={14} style={{ marginRight: 6 }} />{checking ? 'Checking…' : 'Check risk'}</button>
          </form>
          {result?.error && <div role="alert" style={{ marginTop: 12, color: '#9A3412', fontSize: 13 }}>{result.error}</div>}
          {result && !result.error && (
            <div style={{ marginTop: 16, display: 'grid', gridTemplateColumns: 'minmax(180px, 220px) 1fr', gap: 16, alignItems: 'start' }}>
              <div style={{ textAlign: 'center', border: `2px solid ${LEVEL_COLOR[result.delay_risk_level]}`, borderRadius: 12, padding: 16 }}>
                <div style={{ fontSize: 36, fontWeight: 800, color: LEVEL_COLOR[result.delay_risk_level] }}>{Math.round(result.delay_risk * 100)}%</div>
                <div style={{ fontWeight: 700 }}>{result.delay_risk_level} risk of arriving late</div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>{result.commodity} to {result.awc_name}</div>
              </div>
              <div style={{ fontSize: 13 }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Reasons</div>
                <ul style={{ margin: '0 0 10px 18px' }}>{(result.reasons.length ? result.reasons : ['No strong warning signs']).map((r, i) => <li key={i}>{r}</li>)}</ul>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>What to do</div>
                <ul style={{ margin: '0 0 10px 18px' }}>{result.recommendations.map((r, i) => <li key={i}>{r.includes('normal') ? <><CheckCircle2 size={12} color="#15803D" /> {r}</> : <><Truck size={12} /> {r}</>}</li>)}</ul>
                <div style={{ fontSize: 11, color: '#64748B' }}>Assumed: vehicle {result.inputs.vehicle}, source {result.inputs.source_id}, {Math.round(result.inputs.planned_hours)} h planned, {fmt(result.inputs.quantity)} units.</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
