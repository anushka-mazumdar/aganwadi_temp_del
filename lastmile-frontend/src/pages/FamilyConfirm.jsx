import { useCallback, useEffect, useState } from 'react'
import { PhoneCall } from 'lucide-react'
import { api } from '../services/api'

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#']

// Preview of the IVR call a beneficiary receives after the AWW records the take-home ration given.
export default function FamilyConfirm() {
  const [pending, setPending] = useState([])
  const [selected, setSelected] = useState('')
  const [stage, setStage] = useState('menu')
  const [qty, setQty] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    api.getThrPending().then(d => setPending(d.pending || [])).catch(e => setError(e.message))
  }, [])
  useEffect(() => { load() }, [load])

  const call = pending.find(p => String(p.distribution_id) === selected) || pending[0]
  const reset = () => { setStage('menu'); setQty(''); setResult(null); setError(''); setSelected(''); load() }

  const answer = async (digits, receivedQty) => {
    try {
      setResult(await api.confirmThr({ distribution_id: call.distribution_id, digits, received_qty: receivedQty ?? null, channel: 'ivr' }))
      setStage('done')
    } catch (e) {
      setError(e.message)
    }
  }

  const press = (k) => {
    if (!call || stage === 'done') return
    setError('')
    if (stage === 'menu') {
      if (k === '1' || k === '3') answer(k)
      else if (k === '2') setStage('qty')
    } else if (k === '#') {
      if (qty) answer('2', Number(qty))
    } else if (k === '*') setQty(q => q.slice(0, -1))
    else setQty(q => (q + k).slice(0, 5))
  }

  return (
    <div style={{ minHeight: '100vh', background: '#F1F5F9', padding: 16, fontFamily: '"Noto Sans Telugu", Inter, system-ui, sans-serif' }}>
      <div style={{ maxWidth: 360, margin: '0 auto' }}>
        <div style={{ fontSize: 18, fontWeight: 800, color: '#0F172A' }}>Family confirmation call (IVR preview)</div>
        <div style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>The beneficiary's phone rings after the Anganwadi worker records the take-home ration given.</div>
        {pending.length === 0 && !result ? (
          <div style={{ background: '#fff', borderRadius: 12, padding: 16, color: '#64748B' }}>No rations waiting for a family's answer. Record a handover in the worker app (Ration tab) first.</div>
        ) : (
          <>
            {stage !== 'done' && (
              <select aria-label="Call" value={call ? String(call.distribution_id) : ''} onChange={e => { setSelected(e.target.value); setStage('menu'); setQty('') }}
                style={{ width: '100%', padding: 8, borderRadius: 8, border: '1px solid #CBD5E1', marginBottom: 10 }}>
                {pending.map(p => <option key={p.distribution_id} value={p.distribution_id}>{p.beneficiary} · {p.phone} · {p.awc_name} · {p.qty} {p.unit} {p.unit && p.item.toLowerCase().startsWith(p.unit.toLowerCase().replace(/s$/, '')) ? '' : p.item}</option>)}
              </select>
            )}
            <div style={{ background: '#1E293B', borderRadius: 28, padding: '18px 16px 20px' }}>
              <div style={{ background: '#D9F99D', color: '#1A2E05', borderRadius: 10, padding: 12, minHeight: 140, fontSize: 13, lineHeight: 1.5 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, marginBottom: 6 }}><PhoneCall size={12} /> ICDS · {call?.phone}</div>
                {stage === 'menu' && call && <><div>{call.prompt.te}</div><div style={{ fontSize: 11, opacity: 0.75, marginTop: 6 }}>{call.prompt.en}</div></>}
                {stage === 'qty' && call && <><div>{call.prompt.short_qty_te}</div><div style={{ fontSize: 11, opacity: 0.75 }}>{call.prompt.short_qty_en}</div><div style={{ fontSize: 26, fontWeight: 800, marginTop: 6 }}>{qty || '_'}</div></>}
                {stage === 'done' && result && <div style={{ fontWeight: 700 }}>{result.reply_te}</div>}
                {error && <div style={{ color: '#991B1B', fontWeight: 700, fontSize: 12, marginTop: 6 }}>{error}</div>}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 14 }}>
                {KEYS.map(k => (
                  <button key={k} aria-label={`Key ${k}`} onClick={() => press(k)} disabled={stage === 'done'}
                    style={{ padding: '10px 0', borderRadius: 12, border: 'none', fontSize: 18, fontWeight: 700, color: '#fff', cursor: 'pointer',
                      background: stage === 'menu' && ['1', '2', '3'].includes(k) ? '#F5A800' : '#334155', opacity: stage === 'done' ? 0.5 : 1 }}>{k}</button>
                ))}
              </div>
            </div>
            {stage === 'done' && (
              <div style={{ marginTop: 12 }}>
                {result.issue_id && <div style={{ padding: 10, borderRadius: 8, background: '#FFF7ED', color: '#9A3412', fontSize: 13, marginBottom: 8 }}>A problem has been raised for the sector supervisor.</div>}
                <button onClick={reset} style={{ width: '100%', padding: 12, borderRadius: 10, border: 'none', background: '#F59E0B', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Next call</button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
