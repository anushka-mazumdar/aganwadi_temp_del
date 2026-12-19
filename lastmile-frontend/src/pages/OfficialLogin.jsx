import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { LogIn, ShieldCheck, LogOut } from 'lucide-react'
import { api } from '../services/api'
import { setOfficialSession, logoutOfficial, useOfficial } from '../services/official'
import PageHeader from '../components/PageHeader'


export default function OfficialLogin() {
  const navigate = useNavigate()
  const official = useOfficial()
  const [phone, setPhone] = useState('')
  const [sent, setSent] = useState(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)


  const request = async (e) => {
    e?.preventDefault()
    setBusy(true); setError('')
    try { setSent(await api.officialRequestOtp(phone)); setCode('') } catch (err) { setError(err.message) } finally { setBusy(false) }
  }
  const verify = async (e) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const r = await api.officialVerifyOtp(phone, code)
      setOfficialSession({ token: r.token, official: r.official })
      navigate('/supply')
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <div>
      <PageHeader title="Official Login" subtitle="Supervisors, CDPOs / BCAs, DCDAs / DPAs and the State team each see their own area" tag="ROLE-BASED ACCESS" />

      {official && (
        <div className="card" style={{ marginBottom: 16, maxWidth: 640 }}>
          <div className="card-body" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700 }}><ShieldCheck size={16} color="#15803D" /> Logged in as {official.name}</div>
              <div style={{ fontSize: 13, color: '#475569' }}>{official.role_label} · {official.scope_label}</div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-primary" onClick={() => navigate('/supply')}>Open my supply status</button>
              <button className="btn btn-outline" onClick={logoutOfficial}><LogOut size={14} style={{ marginRight: 6 }} />Log out</button>
            </div>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' }}>
        <div className="card">
          <div className="card-header"><div>
            <div className="card-title">Log in with your mobile number</div>
            <div className="card-subtitle">A 6-digit code is sent to the registered number. The login lasts 12 hours on this device.</div>
          </div></div>
          <div className="card-body">
            <form onSubmit={sent ? verify : request} style={{ display: 'grid', gap: 12, maxWidth: 320 }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Mobile number
                <input className="form-control" inputMode="numeric" autoComplete="tel" value={phone} disabled={!!sent}
                  onChange={e => setPhone(e.target.value)} placeholder="10-digit mobile" style={{ display: 'block', marginTop: 4, width: '100%' }} required />
              </label>
              {sent && (
                <>
                  <div style={{ fontSize: 13, color: '#334155' }}>Code sent to {sent.sent_to} for <strong>{sent.name}</strong>. Valid {sent.expires_in_minutes} minutes.</div>
                  {sent.demo_code && (
                    <div style={{ fontSize: 13, padding: '8px 12px', borderRadius: 8, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E' }}>
                      Demo mode (no SMS connected): your code is <strong style={{ letterSpacing: 2 }}>{sent.demo_code}</strong>
                    </div>
                  )}
                  <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>6-digit code
                    <input className="form-control" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code}
                      onChange={e => setCode(e.target.value.replace(/\D/g, ''))} style={{ display: 'block', marginTop: 4, width: '100%', letterSpacing: 4 }} required />
                  </label>
                </>
              )}
              {error && <div role="alert" style={{ fontSize: 13, color: '#9A3412' }}>{error}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn btn-primary" disabled={busy}><LogIn size={14} style={{ marginRight: 6 }} />{sent ? 'Log in' : 'Send code'}</button>
                {sent && <button type="button" className="btn btn-outline" onClick={() => { setSent(null); setCode(''); setError('') }}>Change number</button>}
              </div>
            </form>
          </div>
        </div>

      </div>
    </div>
  )
}
