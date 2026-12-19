import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle, PauseCircle, MinusCircle, Printer, PhoneCall, AlertTriangle, Truck } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

const MAX_SHOWN = 300 // rows drawn at once; the count above each list is the full total

const DECISION_STYLE = {
  RELEASE: { label: 'Release', cls: 'badge-low' },
  PART: { label: 'Part release', cls: 'badge-medium' },
  HOLD: { label: 'Hold', cls: 'badge-high' },
  WITHHOLD: { label: 'Withhold', cls: 'badge-critical' },
}
const GRADE_COLOR = { A: '#16A34A', B: '#65A30D', C: '#EA580C', D: '#DC2626' }
const FILTERS = ['ALL', 'WITHHOLD', 'PART', 'HOLD', 'RELEASE']

const kits = (n) => `${(n ?? 0).toLocaleString('en-IN')} kit${n === 1 ? '' : 's'}`
const rupees = (n) => (n == null ? null : `₹${Math.round(n).toLocaleString('en-IN')}`)

function GradeBadge({ grade, size = 44 }) {
  return (
    <div style={{
      width: size, height: size, borderRadius: 10, background: GRADE_COLOR[grade], color: '#fff',
      fontWeight: 800, fontSize: size * 0.5, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
    }}>{grade}</div>
  )
}

function ProofBar({ release, deduct, hold }) {
  const total = release + deduct + hold || 1
  const seg = (v, color) => <div style={{ width: `${(v / total) * 100}%`, background: color }} />
  return (
    <div style={{ display: 'flex', height: 8, borderRadius: 4, overflow: 'hidden', background: '#E2E8F0', minWidth: 80 }}>
      {seg(release, '#16A34A')}{seg(deduct, '#DC2626')}{seg(hold, '#F59E0B')}
    </div>
  )
}

function MoneyCard({ icon, title, kitsValue, amount, tone, children }) {
  const c = { green: ['#F0FDF4', '#BBF7D0', '#166534'], amber: ['#FFFBEB', '#FDE68A', '#92400E'], red: ['#FEF2F2', '#FECACA', '#991B1B'] }[tone]
  return (
    <div style={{ background: c[0], border: `1px solid ${c[1]}`, borderRadius: 12, padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: c[2], fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.4 }}>{icon}{title}</div>
      <div style={{ fontSize: 26, fontWeight: 800, color: '#0F172A', marginTop: 6 }}>{kitsValue}</div>
      {amount && <div style={{ fontSize: 15, fontWeight: 700, color: c[2] }}>{amount}</div>}
      <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>{children}</div>
    </div>
  )
}

export default function PayOnProof() {
  const navigate = useNavigate()
  const [suppliers, setSuppliers] = useState([])
  const [grading, setGrading] = useState([])
  const [excluded, setExcluded] = useState('')
  const [selected, setSelected] = useState('')
  const [rateInput, setRateInput] = useState('')
  const [statement, setStatement] = useState(null)
  const [filter, setFilter] = useState('ALL')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const rate = Number(rateInput) > 0 ? Number(rateInput) : undefined

  useEffect(() => {
    api.getPayOnProofSuppliers()
      .then(d => {
        setSuppliers(d.suppliers || [])
        setGrading(d.grading || [])
        setExcluded(d.excluded || '')
        setSelected(d.suppliers?.[0]?.supplier_id || '')
        if (!d.suppliers?.length) setLoading(false)
      })
      .catch(e => { setError(e.message || 'Could not load suppliers'); setLoading(false) })
  }, [])

  const fetchStatement = useCallback(() => {
    if (!selected) return
    api.getPayOnProofStatement(selected, rate)
      .then(d => { setStatement(d); setError('') })
      .catch(e => setError(e.message || 'Could not load statement'))
      .finally(() => setLoading(false))
  }, [selected, rate])

  useEffect(() => { fetchStatement() }, [fetchStatement])

  if (loading) {
    return (
      <div className="empty-state">
        <div className="loading-spinner" style={{ width: 32, height: 32, margin: '0 auto' }} />
        <p style={{ marginTop: 16 }}>Preparing supplier statements...</p>
      </div>
    )
  }

  const t = statement?.totals
  const a = t?.amounts
  const lines = (statement?.lines || []).filter(l => filter === 'ALL' || l.decision === filter)

  return (
    <div>
      <PageHeader
        title="Pay-on-Proof"
        subtitle="Supports supplier payment on what each Anganwadi centre confirms it received; payment rules stay with the department and the contract"
        tag="SUPPLIER PAYMENTS"
      />

      {error && (
        <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13 }}>{error}</div>
      )}

      {/* Supplier cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 12, marginBottom: 8 }}>
        {suppliers.map(s => (
          <button
            key={s.supplier_id}
            onClick={() => setSelected(s.supplier_id)}
            style={{
              display: 'flex', gap: 12, alignItems: 'center', textAlign: 'left', padding: 14, borderRadius: 12, cursor: 'pointer',
              background: '#fff', border: `2px solid ${selected === s.supplier_id ? '#F5A800' : '#E2E8F0'}`
            }}
          >
            <GradeBadge grade={s.grade} />
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700, color: '#0F172A' }}>{s.supplier_name}</div>
              <div style={{ fontSize: 11, color: '#64748B' }}>{s.supplier_id} · {s.meaning}</div>
              <div style={{ marginTop: 6 }}><ProofBar release={s.kits_release} deduct={s.kits_deduct} hold={s.kits_hold} /></div>
              <div style={{ fontSize: 11, color: '#475569', marginTop: 4 }}>{s.proof_of_delivery_pct}% of kits have proof of delivery</div>
            </div>
          </button>
        ))}
      </div>
      {excluded && <div style={{ fontSize: 11, color: '#94A3B8', marginBottom: 20 }}>{excluded}</div>}

      {statement && (
        <>
          {/* Rate + actions */}
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, margin: '8px 0 14px' }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 800, color: '#0F172A' }}>Payment statement: {statement.supplier_name}</div>
              <div style={{ fontSize: 12, color: '#64748B' }}>{statement.period}</div>
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>
                Contract rate per kit (₹, optional)
                <input
                  type="number" min="0" step="1" inputMode="decimal" placeholder="e.g. 850"
                  value={rateInput} onChange={e => setRateInput(e.target.value)}
                  style={{ display: 'block', marginTop: 4, width: 170, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}
                />
              </label>
              <button className="btn btn-outline" onClick={() => window.print()} style={{ padding: '8px 12px', fontSize: 12 }}>
                <Printer size={14} style={{ marginRight: 6 }} /> Print payment advice
              </button>
            </div>
          </div>

          {/* Money cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14, marginBottom: 16 }}>
            <MoneyCard tone="green" icon={<CheckCircle size={14} />} title="Release now" kitsValue={kits(t.kits_release)} amount={rupees(a?.release)}>
              Receipt confirmed by the AWC
            </MoneyCard>
            <MoneyCard tone="amber" icon={<PauseCircle size={14} />} title="Hold" kitsValue={kits(t.kits_hold)} amount={rupees(a?.hold)}>
              {t.awcs_without_proof} AWCs have not confirmed receipt.{' '}
              <button onClick={() => navigate('/receipts')} style={{ border: 'none', background: 'none', color: '#B45309', fontWeight: 700, cursor: 'pointer', padding: 0, fontSize: 12 }}>
                <PhoneCall size={11} style={{ verticalAlign: -1 }} /> Get confirmations
              </button>
            </MoneyCard>
            <MoneyCard tone="red" icon={<MinusCircle size={14} />} title="Deduct" kitsValue={kits(t.kits_deduct)} amount={rupees(a?.deduct)}>
              Confirmed not received at the AWC
            </MoneyCard>
          </div>
          {a && (
            <div style={{ fontSize: 12, color: '#475569', marginBottom: 16 }}>
              Invoiced {rupees(a.invoiced)} for {kits(t.kits_dispatched)} at {rupees(a.rate_per_kit)} per kit.
            </div>
          )}

          {/* Grade + data quality */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 14, marginBottom: 20 }}>
            <div className="card"><div className="card-body" style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
              <GradeBadge grade={statement.grade} size={52} />
              <div>
                <div style={{ fontWeight: 700 }}>{statement.meaning}</div>
                <div style={{ fontSize: 12, color: '#64748B', marginTop: 4 }}>
                  {t.proof_of_delivery_pct}% of kits have proof of delivery · {t.confirmed_missing_pct}% confirmed missing.
                  The grade improves as AWCs confirm receipt.
                </div>
                <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 6 }}>
                  {grading.map(g => `${g.grade}: ${g.meaning}`).join(' · ')}
                </div>
              </div>
            </div></div>
            {statement.data_quality?.length > 0 && (
              <div style={{ padding: 14, borderRadius: 12, background: '#FFFBEB', border: '1px solid #FDE68A' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: 13, color: '#92400E', marginBottom: 6 }}>
                  <AlertTriangle size={14} /> Check before paying
                </div>
                {statement.data_quality.map(q => <div key={q} style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>• {q}</div>)}
              </div>
            )}
          </div>

          {/* By driver */}
          <div className="card" style={{ marginBottom: 20 }}>
            <div className="card-header"><div>
              <div className="card-title">By driver and vehicle</div>
              <div className="card-subtitle">Routes with missing or unconfirmed kits first</div>
            </div></div>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead><tr><th>Driver</th><th>Vehicle</th><th>AWCs</th><th>Kits sent</th><th>Released</th><th>Held</th><th>Deducted</th><th>Proof of delivery</th></tr></thead>
                <tbody>
                  {statement.by_driver.map(d => (
                    <tr key={d.driver}>
                      <td style={{ fontWeight: 600, textTransform: 'capitalize' }}><Truck size={12} style={{ marginRight: 6, color: '#F5A800' }} />{d.driver}</td>
                      <td style={{ fontFamily: 'monospace', fontSize: 12 }}>{d.vehicle}</td>
                      <td>{d.deliveries}</td>
                      <td>{d.kits_dispatched}</td>
                      <td style={{ color: '#166534' }}>{d.kits_release}</td>
                      <td style={{ color: '#92400E' }}>{d.kits_hold}</td>
                      <td style={{ color: '#991B1B', fontWeight: d.kits_deduct ? 700 : 400 }}>{d.kits_deduct}</td>
                      <td style={{ minWidth: 140 }}>
                        <ProofBar release={d.kits_release} deduct={d.kits_deduct} hold={d.kits_hold} />
                        <div style={{ fontSize: 11, color: '#64748B', marginTop: 3 }}>{d.proof_of_delivery_pct}%</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Lines */}
          <div className="card">
            <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div className="card-title">Delivery lines</div>
                <div className="card-subtitle">{statement.rule}</div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {FILTERS.map(f => (
                  <button
                    key={f} onClick={() => setFilter(f)}
                    className={`btn ${filter === f ? 'btn-primary' : 'btn-outline'}`}
                    style={{ padding: '4px 10px', fontSize: 11 }}
                  >{f === 'ALL' ? 'All' : DECISION_STYLE[f].label}</button>
                ))}
              </div>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead><tr><th>AWC</th><th>Sector</th><th>Driver</th><th>Sent</th><th>Received</th><th>Proof</th><th>Decision</th></tr></thead>
                <tbody>
                  {lines.length === 0 ? (
                    <tr><td colSpan={7} style={{ textAlign: 'center', padding: 20, color: '#9CA3AF' }}>No lines</td></tr>
                  ) : lines.slice(0, MAX_SHOWN).map(l => (
                    <tr key={l.line_id}>
                      <td style={{ fontWeight: 600 }}>{l.awc_name}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{l.awc_id}</div></td>
                      <td>{l.sector}</td>
                      <td style={{ textTransform: 'capitalize' }}>{l.driver || '--'}</td>
                      <td>{l.kits_dispatched}</td>
                      <td>{l.decision === 'HOLD' ? <span style={{ color: '#94A3B8' }}>Not confirmed</span> : l.kits_confirmed}</td>
                      <td style={{ fontSize: 12 }}>{l.proof}</td>
                      <td>
                        <span className={`badge ${DECISION_STYLE[l.decision].cls}`}>{DECISION_STYLE[l.decision].label}</span>
                        <div style={{ fontSize: 11, color: '#64748B', marginTop: 3 }}>{l.action}</div>
                      </td>
                    </tr>
                  ))}
                  {lines.length > MAX_SHOWN && (
                  <tr><td colSpan={7} style={{ fontSize: 12, color: '#64748B', textAlign: 'center' }}>Showing the first {MAX_SHOWN} of {lines.length.toLocaleString('en-IN')}</td></tr>
                )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
