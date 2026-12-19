import { useState } from 'react'
import { Truck, CheckCircle } from 'lucide-react'
import { api } from '../services/api'

const input = { width: '100%', padding: 12, borderRadius: 10, border: '1px solid #CBD5E1', fontSize: 16, marginTop: 4, boxSizing: 'border-box' }
const label = { display: 'block', fontSize: 13, fontWeight: 600, color: '#475569', marginTop: 10 }

// Driver closes a delivery with the 6-digit code the Anganwadi worker gives after counting the stock.
export default function DriverHandshake() {
  const [form, setForm] = useState(() => {
    try { return { awc_id: '', code: '', qty: '', ...JSON.parse(localStorage.getItem('driver-profile') || '{}') } } catch { return { awc_id: '', code: '', qty: '' } }
  })
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm(f => ({ ...f, [k]: e.target.value }))

  const submit = async () => {
    setBusy(true); setError(''); setResult(null)
    try {
      try { localStorage.setItem('driver-profile', JSON.stringify({ driver: form.driver || '', vehicle: form.vehicle || '' })) } catch { /* ignore */ }
      const res = await api.driverHandshake({ awc_id: form.awc_id.trim(), code: form.code.trim(), qty_delivered: Number(form.qty), driver: form.driver || null, vehicle: form.vehicle || null })
      setResult(res)
      setForm(f => ({ ...f, awc_id: '', code: '', qty: '' }))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: '#EFF6FF', padding: 16, fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div style={{ maxWidth: 420, margin: '20px auto' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 22, fontWeight: 800, color: '#1E3A8A' }}><Truck /> Delivery handshake</div>
        <div style={{ fontSize: 13, color: '#475569', marginTop: 4 }}>Hand over the stock, let the Anganwadi worker count it, then enter the code the worker gives you.</div>
        <div style={{ background: '#fff', borderRadius: 14, padding: 16, marginTop: 14, boxShadow: '0 1px 3px rgba(15,23,42,0.08)' }}>
          <label style={label}>AWC code<input style={input} inputMode="numeric" value={form.awc_id} onChange={set('awc_id')} /></label>
          <label style={label}>6-digit code from the Anganwadi worker
            <input style={{ ...input, letterSpacing: 6, fontSize: 22, fontWeight: 800 }} inputMode="numeric" maxLength={6} value={form.code} onChange={e => setForm(f => ({ ...f, code: e.target.value.replace(/\D/g, '') }))} />
          </label>
          <label style={label}>Quantity handed over<input style={input} type="number" inputMode="numeric" min="0" value={form.qty} onChange={set('qty')} /></label>
          <label style={label}>Driver name<input style={input} value={form.driver || ''} onChange={set('driver')} /></label>
          <label style={label}>Vehicle number<input style={input} value={form.vehicle || ''} onChange={set('vehicle')} /></label>
          {error && <div role="alert" style={{ marginTop: 10, color: '#991B1B', fontSize: 14 }}>{error}</div>}
          <button onClick={submit} disabled={busy || !form.awc_id || form.code.length !== 6 || form.qty === ''}
            style={{ width: '100%', marginTop: 14, padding: 14, borderRadius: 12, border: 'none', background: '#2563EB', color: '#fff', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>
            {busy ? 'Checking…' : 'Close delivery'}
          </button>
        </div>
        {result && (
          <div role="status" style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 14, padding: 14, marginTop: 14, color: '#166534' }}>
            <div style={{ fontWeight: 800 }}><CheckCircle size={16} style={{ verticalAlign: -3 }} /> Delivery closed: {result.awc_name}</div>
            <div style={{ fontSize: 13, marginTop: 4 }}>{result.confirmation.received_qty} of {result.confirmation.dispatched_qty} {result.confirmation.commodity}, verified by the worker's code.</div>
            {result.follow_up && <div style={{ fontSize: 13, marginTop: 6, color: '#9A3412' }}>{result.follow_up}</div>}
          </div>
        )}
      </div>
    </div>
  )
}
