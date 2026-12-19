import { useCallback, useEffect, useState } from 'react'
import { PhoneCall, CheckCircle, AlertTriangle, XCircle, Clock, Send, Phone, ArrowRight } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

const MAX_SHOWN = 300 // rows drawn at once; the count above each list is the full total

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']

const RESPONSE_STYLE = {
  RECEIVED_ALL: { label: 'Received all', cls: 'badge-low', icon: CheckCircle },
  RECEIVED_SHORT: { label: 'Received less', cls: 'badge-high', icon: AlertTriangle },
  NOT_RECEIVED: { label: 'Nothing received', cls: 'badge-critical', icon: XCircle },
}
const ESCALATION_CLS = { CDPO: 'badge-critical', SUPERVISOR: 'badge-high', NONE: 'badge-blue' }

function Kpi({ label, value, variant, icon }) {
  return (
    <div className={`kpi-card ${variant}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value">{typeof value === 'number' ? value.toLocaleString('en-IN') : (value ?? '--')}</div>
      <div className={`kpi-icon ${variant}`}>{icon}</div>
    </div>
  )
}

// Simulated feature phone running the IVR call for one pending delivery.
function PhoneSimulator({ pending, onConfirmed }) {
  const [awcId, setAwcId] = useState('')
  const [stage, setStage] = useState('menu') // menu | qty | done
  const [qty, setQty] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const call = pending.find(p => p.delivery_id === awcId) || pending[0]

  const reset = (nextId) => {
    setAwcId(nextId ?? '')
    setStage('menu')
    setQty('')
    setResult(null)
    setError('')
  }

  const submit = async (digits, receivedQty) => {
    setBusy(true)
    setError('')
    try {
      const res = await api.confirmReceiptIvr({
        awc_id: call.awc_id, commodity: call.commodity, batch: call.batch, digits, received_qty: receivedQty, channel: 'ivr',
      })
      setResult(res)
      setStage('done')
      onConfirmed()
    } catch (e) {
      setError(e.message || 'Could not record the response')
    } finally {
      setBusy(false)
    }
  }

  const press = (key) => {
    if (busy || !call) return
    if (stage === 'menu') {
      if (key === '1' || key === '3') submit(key)
      else if (key === '2') setStage('qty')
      else setError('Press 1, 2 or 3')
    } else if (stage === 'qty') {
      if (key === '#') {
        if (qty === '') return setError('Enter a number, then #')
        submit('2', Number(qty))
      } else if (key === '*') {
        setQty(q => q.slice(0, -1))
      } else {
        setError('')
        setQty(q => (q + key).slice(0, 4))
      }
    }
  }

  if (!call) {
    return (
      <div className="card"><div className="card-body empty-state">
        <CheckCircle size={28} color="#16A34A" />
        <p>Every dispatched delivery has been confirmed.</p>
      </div></div>
    )
  }

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <div className="card-title">AWW Phone (simulated IVR call)</div>
          <div className="card-subtitle">The system calls the Anganwadi worker. The worker answers with one key press.</div>
        </div>
      </div>
      <div className="card-body">
        {stage === 'done' && result ? (
          <div style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
            Call ended
            <div style={{ marginTop: 6, padding: '8px 10px', borderRadius: 8, background: '#F1F5F9', fontSize: 13, color: '#0F172A' }}>
              {result.awc_name} ({result.confirmation.awc_id}) · {result.sector}
            </div>
          </div>
        ) : (
        <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
          Calling Anganwadi centre
          <select
            value={call.delivery_id}
            onChange={e => reset(e.target.value)}
            style={{ display: 'block', width: '100%', marginTop: 6, padding: '8px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
          >
            {pending.slice(0, MAX_SHOWN).map(p => (
              <option key={p.delivery_id} value={p.delivery_id}>
                {p.awc_name} ({p.awc_id}) · {p.sector} · {p.dispatched_qty} × {p.commodity} · {p.month}
              </option>
            ))}
          </select>
        </label>
        )}

        <div style={{
          margin: '16px auto 0', maxWidth: 280, background: '#1E293B', borderRadius: 28, padding: '18px 16px 20px',
          boxShadow: '0 10px 25px rgba(15, 23, 42, 0.25)'
        }}>
          <div style={{
            background: '#D9F99D', color: '#1A2E05', borderRadius: 10, padding: 12, minHeight: 150,
            fontSize: 13, lineHeight: 1.5, fontFamily: '"Noto Sans Telugu", system-ui, sans-serif'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, marginBottom: 6 }}>
              <PhoneCall size={12} /> LastMile AI · ICDS
            </div>
            {stage === 'menu' && (
              <>
                <div>{call.prompt.te}</div>
                <div style={{ fontSize: 11, opacity: 0.75, marginTop: 6 }}>{call.prompt.en}</div>
              </>
            )}
            {stage === 'qty' && (
              <>
                <div>{call.prompt.short_qty_te}</div>
                <div style={{ fontSize: 11, opacity: 0.75, marginTop: 4 }}>{call.prompt.short_qty_en} (* to delete)</div>
                <div style={{ fontSize: 26, fontWeight: 800, marginTop: 8, letterSpacing: 2 }}>{qty || '_'}</div>
              </>
            )}
            {stage === 'done' && result && (
              <>
                <div style={{ fontWeight: 700 }}>{result.reply_te}</div>
                <div style={{ fontSize: 11, opacity: 0.75, marginTop: 6 }}>
                  Recorded: {RESPONSE_STYLE[result.confirmation.response].label} ({result.confirmation.received_qty} of {result.confirmation.dispatched_qty})
                </div>
              </>
            )}
            {busy && <div style={{ fontSize: 11, marginTop: 6 }}>Sending...</div>}
            {error && <div style={{ fontSize: 11, marginTop: 6, color: '#991B1B', fontWeight: 700 }}>{error}</div>}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 14 }}>
            {KEYS.map(k => (
              <button
                key={k}
                onClick={() => press(k)}
                disabled={busy || stage === 'done'}
                aria-label={`Key ${k}`}
                style={{
                  padding: '10px 0', borderRadius: 12, border: 'none', fontSize: 18, fontWeight: 700,
                  background: ['1', '2', '3'].includes(k) && stage === 'menu' ? '#F5A800' : '#334155',
                  color: '#fff', cursor: busy || stage === 'done' ? 'default' : 'pointer', opacity: stage === 'done' ? 0.5 : 1
                }}
              >{k}</button>
            ))}
          </div>
        </div>

        {stage === 'done' && result && (
          <div style={{ marginTop: 16 }}>
            {result.follow_up && (
              <div style={{ display: 'flex', gap: 8, padding: '10px 12px', borderRadius: 8, background: '#FFF7ED', color: '#9A3412', fontSize: 12, marginBottom: 10 }}>
                <Send size={14} style={{ flexShrink: 0, marginTop: 1 }} /> {result.follow_up}
              </div>
            )}
            <button className="btn btn-primary" onClick={() => reset('')} style={{ width: '100%', justifyContent: 'center' }}>
              Next call <ArrowRight size={14} style={{ marginLeft: 6 }} />
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default function ReceiptConfirmation() {
  const [pending, setPending] = useState([])
  const [summary, setSummary] = useState(null)
  const [log, setLog] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchAll = useCallback(() => {
    Promise.all([api.getPendingReceipts(), api.getReceiptSummary(), api.getReceiptConfirmations()])
      .then(([p, s, c]) => {
        setPending(p.pending || [])
        setSummary(s)
        setLog(c.confirmations || [])
        setError('')
      })
      .catch(e => setError(e.message || 'Could not load receipt data'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    fetchAll()
  }, [fetchAll])

  if (loading) {
    return (
      <div className="empty-state">
        <div className="loading-spinner" style={{ width: 32, height: 32, margin: '0 auto' }} />
        <p style={{ marginTop: 16 }}>Loading deliveries...</p>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="AWW Receipt Confirmation"
        subtitle="Anganwadi workers confirm deliveries with one key press in Telugu. Designed to work on any phone, with no internet or app needed."
        tag="PROOF OF DELIVERY"
      />

      {error && (
        <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>{error}</span>
          <button className="btn btn-outline" onClick={() => { setLoading(true); fetchAll() }} style={{ padding: '4px 12px', fontSize: 12 }}>Retry</button>
        </div>
      )}

      {/* How it works */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 20, fontSize: 12, color: '#475569' }}>
        {[
          'Supplier dispatches kits',
          'System calls the AWW in Telugu',
          'AWW presses 1 (all), 2 (less) or 3 (nothing)',
          'No answer in 72 h → sector supervisor; 7 days → CDPO',
        ].map((step, i) => (
          <div key={step} style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fff', border: '1px solid #E2E8F0', borderRadius: 999, padding: '6px 12px' }}>
            <span style={{ width: 20, height: 20, borderRadius: '50%', background: '#F5A800', color: '#fff', fontWeight: 800, fontSize: 11, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{i + 1}</span>
            {step}
          </div>
        ))}
      </div>

      <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
        <Kpi label="Awaiting Confirmation" value={summary?.still_pending} variant="warning" icon={<Clock size={18} />} />
        <Kpi label="Received All" value={summary?.received_all} variant="success" icon={<CheckCircle size={18} />} />
        <Kpi label="Received Less" value={summary?.received_short} variant="yellow" icon={<AlertTriangle size={18} />} />
        <Kpi label="Nothing Received" value={summary?.not_received} variant="critical" icon={<XCircle size={18} />} />
        <Kpi label="Escalated to CDPO" value={summary?.escalated_to_cdpo} variant="info" icon={<Phone size={18} />} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20, marginBottom: 20 }}>
        <PhoneSimulator pending={pending} onConfirmed={fetchAll} />

        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">Waiting for the AWW</div>
              <div className="card-subtitle">{summary?.scope?.label}: dispatched with no receipt in department records</div>
            </div>
          </div>
          <div style={{ overflowX: 'auto', maxHeight: 520, overflowY: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr><th>AWC</th><th>Sector</th><th>Kits</th><th>Days</th><th>Status</th><th>Notified</th></tr>
              </thead>
              <tbody>
                {pending.length === 0 ? (
                  <tr><td colSpan={6} style={{ textAlign: 'center', padding: 20, color: '#9CA3AF' }}>Nothing pending</td></tr>
                ) : pending.slice(0, MAX_SHOWN).map(p => (
                  <tr key={p.delivery_id}>
                    <td style={{ fontWeight: 600 }}>{p.awc_name}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{p.awc_id}</div></td>
                    <td>{p.sector}</td>
                    <td>{p.dispatched_qty}</td>
                    <td>{Math.floor(p.days_since_dispatch)}</td>
                    <td><span className={`badge ${ESCALATION_CLS[p.escalation.level]}`}>{p.escalation.label}</span></td>
                    <td style={{ fontSize: 12 }}>{p.escalation.level === 'NONE' ? '--' : p.notify[p.escalation.level]}</td>
                  </tr>
                ))}
                {pending.length > MAX_SHOWN && (
                  <tr><td colSpan={6} style={{ fontSize: 12, color: '#64748B', textAlign: 'center' }}>Showing the first {MAX_SHOWN} of {pending.length.toLocaleString('en-IN')}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Responses from Anganwadi Workers</div>
            <div className="card-subtitle">Newest first. These also update the dashboard's receipt KPIs and alerts.</div>
          </div>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead>
              <tr><th>Time</th><th>AWC</th><th>Sector</th><th>Response</th><th>Received</th><th>Channel</th></tr>
            </thead>
            <tbody>
              {log.length === 0 ? (
                <tr><td colSpan={6} style={{ textAlign: 'center', padding: 20, color: '#9CA3AF' }}>No responses yet. Use the phone to answer a call.</td></tr>
              ) : log.map(c => {
                const st = RESPONSE_STYLE[c.response]
                const Icon = st.icon
                return (
                  <tr key={c.id}>
                    <td style={{ fontSize: 12 }}>{new Date(c.confirmed_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td style={{ fontWeight: 600 }}>{c.awc_name} <span style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{c.awc_id}</span></td>
                    <td>{c.sector}</td>
                    <td><span className={`badge ${st.cls}`}><Icon size={11} style={{ marginRight: 4, verticalAlign: -1 }} />{st.label}</span></td>
                    <td>{c.received_qty} of {c.dispatched_qty}</td>
                    <td style={{ textTransform: 'uppercase', fontSize: 11 }}>{c.channel}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
