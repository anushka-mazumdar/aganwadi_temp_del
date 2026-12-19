import { useCallback, useEffect, useState } from 'react'
import { Smartphone, Truck, AlertTriangle, Package, CheckCircle, ExternalLink } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : 'No activity yet')

export default function PilotCentres() {
  const [pilot, setPilot] = useState(null)
  const [ids, setIds] = useState('')
  const [issues, setIssues] = useState([])
  const [resolution, setResolution] = useState({})
  const [workers, setWorkers] = useState({})
  const [phoneForm, setPhoneForm] = useState({})
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [needsLogin, setNeedsLogin] = useState(false)
  const [saving, setSaving] = useState('')

  const load = useCallback(() => {
    // Worker phones are visible only to a logged-in official; the rest of the page works without.
    Promise.all([api.getPilot(), api.getFieldIssues('ALL'), api.getWorkers().catch(e => (e.status === 401 || e.status === 403 ? { workers: [], needsLogin: true } : Promise.reject(e)))])
      .then(([p, i, w]) => {
        setNeedsLogin(!!w.needsLogin)
        setPilot(p); setIssues(i.issues || []); setIds(p.centres.map(c => c.awc_id).join(', '))
        setWorkers(Object.fromEntries((w.workers || []).map(x => [x.awc_id, x])))
      })
      .catch(e => setError(e.message))
  }, [])
  useEffect(() => { load() }, [load])

  const save = async () => {
    setError(''); setMessage('Saving the pilot list. The first save after the backend starts can take a minute.'); setSaving('pilot')
    try {
      const list = ids.split(/[\s,]+/).filter(Boolean)
      const p = await api.setPilot(list)
      setPilot(p); setIds(p.centres.map(c => c.awc_id).join(', ')); setMessage(`Pilot set to ${p.centres.length} centre${p.centres.length === 1 ? '' : 's'}. Add each worker's phone below.`)
    } catch (e) {
      setMessage(''); setError(e.message)
    } finally {
      setSaving('')
    }
  }

  const saveWorker = async (awcId) => {
    const f = phoneForm[awcId] || {}
    setError(''); setMessage(''); setSaving(awcId)
    try {
      const w = await api.setWorker(awcId, f.phone || '', f.name || '')
      setWorkers(ws => ({ ...ws, [awcId]: w }))
      setPhoneForm(p => ({ ...p, [awcId]: undefined }))
      setMessage(`Worker phone saved for ${awcId}. The worker can now log in to the app with this centre code and a one-time code.`)
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving('')
    }
  }

  const resolve = async (id) => {
    try {
      await api.resolveFieldIssue(id, resolution[id] || '')
      setResolution(r => ({ ...r, [id]: '' }))
      load()
    } catch (e) {
      setError(e.message)
    }
  }

  const appUrl = `${window.location.origin}/aww`
  const driverUrl = `${window.location.origin}/driver`

  return (
    <div>
      <PageHeader title="Pilot Centres" subtitle="Live status of the Anganwadi centres using the worker app during the evaluation" tag="PILOT" />
      {needsLogin && (
        <div role="note" style={{ marginBottom: 16, padding: '10px 14px', borderRadius: 10, background: '#F0F9FF', border: '1px solid #BAE6FD', color: '#075985', fontSize: 13 }}>
          Log in as an official (<a href="/login">Official login</a>) to see and register worker phone numbers for your centres.
        </div>
      )}
      {error && <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13 }}>{error}</div>}
      {message && <div role="status" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534', fontSize: 13 }}>{message}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16, marginBottom: 20 }}>
        <div className="card"><div className="card-body">
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Pilot AWC codes</div>
          <textarea value={ids} onChange={e => setIds(e.target.value)} placeholder="e.g. 101001, 101032, 101045" aria-label="Pilot AWC codes"
            style={{ width: '100%', minHeight: 70, padding: 10, borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, boxSizing: 'border-box' }} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <button className="btn btn-primary" onClick={save} disabled={!!saving} style={{ padding: '8px 14px', fontSize: 13 }}>{saving === 'pilot' ? 'Saving…' : 'Save pilot list'}</button>
          </div>
        </div></div>
        <div className="card"><div className="card-body" style={{ fontSize: 13, color: '#334155' }}>
          <div style={{ fontWeight: 700, marginBottom: 6 }}>Links to share</div>
          <div><Smartphone size={14} style={{ verticalAlign: -2 }} /> Anganwadi worker app (Telugu, works offline): <a href="/aww" target="_blank" rel="noreferrer">{appUrl} <ExternalLink size={11} /></a></div>
          <div style={{ marginTop: 6 }}><Truck size={14} style={{ verticalAlign: -2 }} /> Driver handshake page: <a href="/driver" target="_blank" rel="noreferrer">{driverUrl} <ExternalLink size={11} /></a></div>
          <div style={{ marginTop: 6 }}><Smartphone size={14} style={{ verticalAlign: -2 }} /> Family confirmation call (IVR preview): <a href="/family" target="_blank" rel="noreferrer">{window.location.origin}/family <ExternalLink size={11} /></a></div>
          <div style={{ marginTop: 8, color: '#64748B' }}>The worker opens the app once, enters the centre code once, and it stays on that phone.</div>
        </div></div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, marginBottom: 20 }}>
        {(pilot?.centres || []).map(c => (
          <div key={c.awc_id} className="card"><div className="card-body">
            <div style={{ fontWeight: 800, fontSize: 15 }}>{c.awc_name} <span style={{ fontWeight: 400, color: '#94A3B8', fontSize: 12 }}>{c.awc_id}</span></div>
            <div style={{ fontSize: 12, color: '#64748B' }}>{c.project} · {c.sector} · {c.district}{c.children != null ? ` · ${c.children} children` : ''}</div>
            <div style={{ marginTop: 8, fontSize: 12, color: '#334155' }}>
              {workers[c.awc_id] && !phoneForm[c.awc_id] ? (
                <span>Worker login phone: <strong>{workers[c.awc_id].phone}</strong>{workers[c.awc_id].name ? ` (${workers[c.awc_id].name})` : ''}
                  <button onClick={() => setPhoneForm(p => ({ ...p, [c.awc_id]: { phone: '', name: workers[c.awc_id].name || '' } }))}
                    style={{ marginLeft: 8, border: 'none', background: 'none', color: '#2563EB', cursor: 'pointer', fontSize: 12, padding: 0 }}>Change</button>
                </span>
              ) : (
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {!workers[c.awc_id] && <span style={{ color: '#B45309', fontWeight: 700 }}>{needsLogin ? 'Worker phone (log in to view or change):' : 'No worker phone yet:'}</span>}
                  <input aria-label={`Worker phone for ${c.awc_id}`} placeholder="10-digit mobile" inputMode="numeric" maxLength={10}
                    value={phoneForm[c.awc_id]?.phone || ''} onChange={e => setPhoneForm(p => ({ ...p, [c.awc_id]: { ...p[c.awc_id], phone: e.target.value.replace(/\D/g, '') } }))}
                    style={{ width: 120, padding: '4px 6px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <input aria-label={`Worker name for ${c.awc_id}`} placeholder="Name (optional)" maxLength={60}
                    value={phoneForm[c.awc_id]?.name || ''} onChange={e => setPhoneForm(p => ({ ...p, [c.awc_id]: { ...p[c.awc_id], name: e.target.value } }))}
                    style={{ width: 120, padding: '4px 6px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
                  <button className="btn btn-outline" disabled={!!saving || (phoneForm[c.awc_id]?.phone || '').length !== 10} onClick={() => saveWorker(c.awc_id)} style={{ padding: '3px 8px', fontSize: 11 }}>{saving === c.awc_id ? 'Saving…' : 'Save'}</button>
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
              <span className={`badge ${c.pending_deliveries ? 'badge-high' : 'badge-low'}`}>{c.pending_deliveries} to confirm</span>
              <span className={`badge ${c.stock_alerts.length ? 'badge-critical' : 'badge-low'}`}><Package size={11} style={{ verticalAlign: -1 }} /> {c.stock_alerts.length} stock alerts</span>
              <span className={`badge ${c.open_issues ? 'badge-critical' : 'badge-low'}`}><AlertTriangle size={11} style={{ verticalAlign: -1 }} /> {c.open_issues} open problems</span>
              {(c.expiry_alerts || []).length > 0 && <span className="badge badge-high">{c.expiry_alerts.length} expiry alerts</span>}
            </div>
            {c.stock_alerts.map(s => (
              <div key={s.item} style={{ fontSize: 12, marginTop: 6, color: s.status === 'OUT' ? '#991B1B' : '#92400E' }}>
                {s.item}: {s.status === 'OUT' ? 'out of stock' : `${s.days_left} days left (runs out ${s.runs_out_on})`}
                {s.suggested_indent != null ? ` · indent ${s.suggested_indent} ${s.unit} next month` : ''}
              </div>
            ))}
            {c.proof_chain && (
              <div style={{ marginTop: 10, padding: 8, borderRadius: 8, background: '#F8FAFC', fontSize: 12, color: '#334155' }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>Proof chain</div>
                <div>Supplier → AWC: {c.proof_chain.awc_confirmed} of {c.proof_chain.deliveries} deliveries confirmed{c.proof_chain.handshake_verified ? ` (${c.proof_chain.handshake_verified} by handshake)` : ''}</div>
                <div>AWC → families: {c.proof_chain.thr_given} rations given, {c.proof_chain.family_confirmed} confirmed by families{c.proof_chain.family_disputed ? <span style={{ color: '#991B1B' }}>, {c.proof_chain.family_disputed} disputed</span> : ''}</div>
              </div>
            )}
            {c.growth?.children > 0 && (
              <div style={{ marginTop: 8, fontSize: 12, color: '#334155' }}>
                <strong>Children:</strong> {c.growth.measured} of {c.growth.children} weighed
                {['SAM', 'MAM', 'SEVERELY_UNDERWEIGHT', 'UNDERWEIGHT', 'FALTERING'].filter(s => c.growth.with_flag[s]).map(s => (
                  <span key={s} style={{ marginLeft: 8, color: s === 'SAM' || s === 'SEVERELY_UNDERWEIGHT' ? '#991B1B' : '#9A3412', fontWeight: 700 }}>
                    {{ SAM: 'SAM', MAM: 'MAM', SEVERELY_UNDERWEIGHT: 'Severely underweight', UNDERWEIGHT: 'Underweight', FALTERING: 'Not gaining weight' }[s]} {c.growth.with_flag[s]}
                  </span>
                ))}
                {c.growth.needing_attention.slice(0, 3).map(k => (
                  <div key={k.id} style={{ marginTop: 2 }}>{k.label || 'Child'} ({Math.floor(k.age_months)} mo): {k.status_en}. {k.action_en}</div>
                ))}
              </div>
            )}
            {(c.expiry_alerts || []).map(a => (
              <div key={a.batch_id} style={{ fontSize: 12, marginTop: 6, color: a.status === 'EXPIRED' ? '#991B1B' : '#7C2D12' }}>
                {a.item}: {a.status === 'EXPIRED' ? `${a.remaining} ${a.unit} expired on ${a.expiry_date}`
                  : a.status === 'WILL_EXPIRE_UNUSED' ? `${a.at_risk_qty} ${a.unit} will expire unused (${a.expiry_date}); move to another AWC`
                  : `use first, expires in ${a.days_to_expiry} days`}
              </div>
            ))}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
              <span style={{ fontSize: 11, color: '#94A3B8' }}>Last activity: {when(c.last_activity)}</span>
              <a href={`/report/${c.awc_id}?lang=en`} style={{ fontSize: 12, fontWeight: 700 }}>Monthly report →</a>
            </div>
          </div></div>
        ))}
        {pilot && pilot.centres.length === 0 && <div style={{ color: '#64748B', fontSize: 13 }}>No pilot centres yet. Add AWC codes above.</div>}
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><div>
          <div className="card-title">Problems reported by Anganwadi workers</div>
          <div className="card-subtitle">Real reports from the worker app. Resolve each with what was done.</div>
        </div></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>Reported</th><th>AWC</th><th>Problem</th><th>Note</th><th>Status</th></tr></thead>
            <tbody>
              {issues.length === 0 ? <tr><td colSpan={5} style={{ textAlign: 'center', padding: 20, color: '#9CA3AF' }}>No problems reported yet</td></tr> : issues.map(i => (
                <tr key={i.id}>
                  <td style={{ fontSize: 12 }}>{when(i.created_at)}</td>
                  <td style={{ fontWeight: 600 }}>{i.awc_name} <span style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{i.awc_id}</span></td>
                  <td>{i.category_label}{i.item ? ` · ${i.item}` : ''}</td>
                  <td style={{ fontSize: 12 }}>{i.note || '--'}</td>
                  <td style={{ minWidth: 220 }}>
                    {i.status === 'OPEN' ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input value={resolution[i.id] || ''} onChange={e => setResolution(r => ({ ...r, [i.id]: e.target.value }))} placeholder="What was done" aria-label="Resolution"
                          style={{ flex: 1, padding: '5px 8px', borderRadius: 6, border: '1px solid #CBD5E1', fontSize: 12 }} />
                        <button className="btn btn-outline" disabled={(resolution[i.id] || '').length < 3} onClick={() => resolve(i.id)} style={{ padding: '4px 8px', fontSize: 11 }}>Resolve</button>
                      </div>
                    ) : (
                      <span style={{ fontSize: 12, color: '#166534' }}><CheckCircle size={12} style={{ verticalAlign: -2 }} /> {i.resolution}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
