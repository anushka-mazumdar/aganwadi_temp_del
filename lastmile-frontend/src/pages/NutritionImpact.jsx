import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts'
import { Baby, Users, PhoneCall, Info, FileText, AlertTriangle } from 'lucide-react'
import { api } from '../services/api'
import NoDepartmentData from '../components/NoDepartmentData'
import PageHeader from '../components/PageHeader'
import { SERIES_COLOR } from '../constants/chartColors'

const MAX_SHOWN = 300 // rows drawn at once; the count above each list is the full total

const fmt = (n) => (n == null ? '--' : Math.round(n).toLocaleString('en-IN'))
const compact = (n) => {
  if (n == null) return '--'
  if (n >= 1e7) return `${(n / 1e7).toFixed(1)} crore`
  if (n >= 1e5) return `${(n / 1e5).toFixed(1)} lakh`
  return fmt(n)
}
const monthLabel = (iso) => new Date(`${iso}-01`).toLocaleString('en-IN', { month: 'short', year: '2-digit' })

function Statement({ icon, tone, big, text, sub, action }) {
  const colors = {
    critical: { bg: '#FEF2F2', border: '#FECACA', fg: '#991B1B' },
    warning: { bg: '#FFFBEB', border: '#FDE68A', fg: '#92400E' },
    info: { bg: '#EFF6FF', border: '#BFDBFE', fg: '#1E40AF' },
  }[tone]
  return (
    <div style={{ background: colors.bg, border: `1px solid ${colors.border}`, borderRadius: 12, padding: 18, display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: colors.fg }}>{icon}<span style={{ fontSize: 28, fontWeight: 800 }}>{big}</span></div>
      <div style={{ fontSize: 14, fontWeight: 600, color: '#0F172A' }}>{text}</div>
      {sub && <div style={{ fontSize: 12, color: '#64748B' }}>{sub}</div>}
      {action}
    </div>
  )
}

function Source({ children }) {
  return (
    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 10, fontWeight: 600, color: '#475569', background: '#F1F5F9', borderRadius: 6, padding: '2px 8px', marginTop: 8 }}>
      <FileText size={10} /> {children}
    </div>
  )
}

export default function NutritionImpact() {
  const navigate = useNavigate()
  const [current, setCurrent] = useState(null)
  const [history, setHistory] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchAll = useCallback(() => {
    Promise.all([api.getImpactCurrent(), api.getImpactHistorical()])
      .then(([c, h]) => { setCurrent(c); setHistory(h); setError('') })
      .catch(e => setError(e.message || 'Could not load impact data'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  if (loading) {
    return (
      <div className="empty-state">
        <div className="loading-spinner" style={{ width: 32, height: 32, margin: '0 auto' }} />
        <p style={{ marginTop: 16 }}>Calculating impact...</p>
      </div>
    )
  }

  const cs = current?.summary
  const counts = current?.beneficiaries_available
  const women = (all, kids) => (all == null || kids == null ? null : all - kids)
  const hs = history?.summary
  const worst = hs?.worst_balamrutham_month
  const balChart = (history?.balamrutham_by_month || []).map(m => ({ ...m, label: monthLabel(m.month) }))

  return (
    <div>
      <PageHeader
        title="Nutrition Impact"
        subtitle="Every BS Kit shortfall at the AWCs, largest first, so the most urgent problems are followed up first"
        tag="MEALS MISSED"
      />

      {error && (
        <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
          <span>{error}</span>
          <button className="btn btn-outline" onClick={() => { setLoading(true); fetchAll() }} style={{ padding: '4px 12px', fontSize: 12 }}>Retry</button>
        </div>
      )}

      {/* ---------------- Current ---------------- */}
      {current && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: '#334155', margin: '8px 0 4px' }}>Right now</h2>
          <p style={{ margin: '0 0 14px', fontSize: 13, color: '#64748B' }}>{current.scope}. {current.method}</p>
          {!counts && <NoDepartmentData compact reason={current.beneficiaries_note} />}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginBottom: 20 }}>
            <Statement
              tone="critical" icon={<Baby size={22} />}
              big={counts ? fmt(cs.children_not_covered) : fmt(cs.kits_missing)}
              text={counts ? 'children did not get their BS Kits' : 'BS Kits dispatched but not received at the AWC'}
              sub={counts
                ? `${fmt(women(cs.beneficiaries_not_covered, cs.children_not_covered))} pregnant or lactating women also affected, at ${fmt(cs.awcs_with_missing_supplies)} AWCs with confirmed missing kits`
                : `${fmt(cs.awcs_with_missing_supplies)} AWCs confirmed receiving fewer kits than dispatched (${fmt(cs.deliveries_with_missing_supplies)} deliveries)`}
            />
            <Statement
              tone="warning" icon={<Users size={22} />}
              big={counts ? fmt(cs.children_at_unconfirmed_awcs) : fmt(cs.awcs_unconfirmed)}
              text={counts ? 'children at AWCs where nobody has confirmed the delivery' : 'AWCs where nobody has confirmed the delivery'}
              sub={counts
                ? `Plus ${fmt(cs.women_at_unconfirmed_awcs)} women, across ${fmt(cs.awcs_unconfirmed)} AWCs. Their supplies may or may not have arrived.`
                : `${fmt(cs.kits_unconfirmed)} kits in ${fmt(cs.deliveries_unconfirmed)} deliveries. They may or may not have arrived.`}
              action={
                <button className="btn btn-primary" onClick={() => navigate('/receipts')} style={{ alignSelf: 'flex-start', marginTop: 4, fontSize: 12, padding: '6px 12px' }}>
                  <PhoneCall size={13} style={{ marginRight: 6 }} /> Ask the AWWs to confirm
                </button>
              }
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20, marginBottom: 28 }}>
            <div className="card">
              <div className="card-header"><div>
                <div className="card-title">Confirmed missing supplies</div>
                <div className="card-subtitle">{counts ? 'Ranked by children not covered' : 'Ranked by kits missing'}</div>
              </div></div>
              <div style={{ overflowX: 'auto', maxHeight: 420, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead><tr><th>AWC</th><th>Kits missing</th>{counts && <><th>Children</th><th>Women</th></>}<th>Reported by</th></tr></thead>
                  <tbody>
                    {current.missing.length === 0 ? (
                      <tr><td colSpan={5} style={{ textAlign: 'center', padding: 20, color: '#9CA3AF' }}>No confirmed shortfalls</td></tr>
                    ) : current.missing.slice(0, MAX_SHOWN).map(m => (
                      <tr key={`${m.awc_id}|${m.item}|${m.batch}`}>
                        <td style={{ fontWeight: 600 }}>{m.awc_name}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{m.awc_id} · {m.sector}{m.month ? ` · ${m.month}` : ''}</div></td>
                        <td>{m.kits_missing} of {m.kits_dispatched}</td>
                        {counts && <>
                          <td style={{ fontWeight: 700, color: '#991B1B' }}>{fmt(m.children_not_covered)}</td>
                          <td>{fmt(women(m.beneficiaries_not_covered, m.children_not_covered))}</td>
                        </>}
                        <td style={{ fontSize: 12 }}>{m.reported_by}</td>
                      </tr>
                    ))}
                    {current.missing.length > MAX_SHOWN && (
                  <tr><td colSpan={5} style={{ fontSize: 12, color: '#64748B', textAlign: 'center' }}>Showing the first {MAX_SHOWN} of {current.missing.length.toLocaleString('en-IN')}</td></tr>
                )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-header"><div>
                <div className="card-title">{counts ? 'Unconfirmed: most children first' : 'Unconfirmed: most kits first'}</div>
                <div className="card-subtitle">{counts ? 'Call these AWCs first. They serve the most children.' : 'Call these AWCs first. They were sent the most kits.'}</div>
              </div></div>
              <div style={{ overflowX: 'auto', maxHeight: 360, overflowY: 'auto' }}>
                <table className="data-table">
                  <thead><tr><th>AWC</th><th>Sector</th>{counts && <><th>Children</th><th>Women</th></>}<th>Kits</th></tr></thead>
                  <tbody>
                    {current.unconfirmed.slice(0, MAX_SHOWN).map(u => (
                      <tr key={`${u.awc_id}|${u.item}|${u.batch}`}>
                        <td style={{ fontWeight: 600 }}>{u.awc_name}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{u.awc_id}</div></td>
                        <td>{u.sector}</td>
                        {counts && <>
                          <td style={{ fontWeight: 700 }}>{fmt(u.children)}</td>
                          <td>{fmt(u.women)}</td>
                        </>}
                        <td>{u.kits_dispatched}</td>
                      </tr>
                    ))}
                    {current.unconfirmed.length > MAX_SHOWN && (
                  <tr><td colSpan={5} style={{ fontSize: 12, color: '#64748B', textAlign: 'center' }}>Showing the first {MAX_SHOWN} of {current.unconfirmed.length.toLocaleString('en-IN')}</td></tr>
                )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}

      {/* ---------------- Historical ---------------- */}
      {history?.available === false && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: '#334155', margin: '8px 0 4px' }}>What past shortfalls cost (2019–22)</h2>
          <NoDepartmentData compact reason={history.reason} />
        </>
      )}
      {history && history.available !== false && (
        <>
          <h2 style={{ fontSize: 18, fontWeight: 800, color: '#334155', margin: '8px 0 4px' }}>What past shortfalls cost (2019–22)</h2>
          <p style={{ margin: '0 0 14px', fontSize: 13, color: '#64748B' }}>
            CAG audit shortfalls converted into people and time, using the ration norms listed at the bottom of this page.
          </p>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16, marginBottom: 20 }}>
            {worst && (
              <Statement
                tone="critical" icon={<Baby size={22} />}
                big={compact(worst.child_months_missed)}
                text={`children went without their Balamrutham in ${monthLabel(worst.month)}`}
                sub={`The worst month: ${worst.short_pct}% of the statewide indent was not supplied.`}
              />
            )}
            <Statement
              tone="warning" icon={<Users size={22} />}
              big={compact(hs.milk_beneficiary_days_missed)}
              text="days of milk missed by women and children in 16 audited projects"
              sub="Over 3 years. Tribal projects were hit hardest."
            />
            <Statement
              tone="info" icon={<Users size={22} />}
              big={compact(hs.egg_beneficiary_months_missed)}
              text="months of eggs missed in 4 audited districts"
              sub="Egg shortfalls were smaller (5–12%) than milk or Balamrutham."
            />
          </div>

          <div className="card" style={{ marginBottom: 20 }}>
            <div className="card-header"><div>
              <div className="card-title">Children who missed Balamrutham, by month</div>
              <div className="card-subtitle">Statewide. Months not reported by CAG are left out.</div>
            </div></div>
            <div className="card-body">
              <ResponsiveContainer width="100%" height={260}>
                <BarChart data={balChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} interval={1} />
                  <YAxis tick={{ fontSize: 11 }} tickFormatter={compact} width={70} />
                  <Tooltip
                    contentStyle={{ fontSize: 12, borderRadius: 8 }}
                    formatter={(v, _n, p) => [`${fmt(v)} children (${p.payload.short_pct}% short)`, 'Missed Balamrutham']}
                  />
                  <Bar dataKey="child_months_missed" fill={SERIES_COLOR} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
              <Source>CAG AP Report No. 5 of 2025, Appendix 4.10</Source>
            </div>
          </div>

          <div className="card" style={{ marginBottom: 20 }}>
            <div className="card-header"><div>
              <div className="card-title">Milk missed, by ICDS project</div>
              <div className="card-subtitle">Ranked by days of milk missed</div>
            </div></div>
            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Project</th><th>District (2025)</th><th>Not supplied</th>
                    <th>Days of milk missed</th><th>Same as … going without for 3 years</th><th>People without milk, per AWC each month</th>
                  </tr>
                </thead>
                <tbody>
                  {history.milk_by_project.map(p => (
                    <tr key={p.icds_project}>
                      <td style={{ fontWeight: 600 }}>{p.icds_project}</td>
                      <td>{p.district_2025}</td>
                      <td>{p.short_supply_pct}%</td>
                      <td style={{ fontWeight: 700 }}>{fmt(p.milk_beneficiary_days_missed)}</td>
                      <td>{fmt(p.full_period_equivalent_beneficiaries)} people</td>
                      <td>{fmt(p.people_without_milk_per_awc_month)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div style={{ padding: '0 16px 16px' }}><Source>CAG AP Report No. 5 of 2025, Appendix 4.9</Source></div>
          </div>

          {/* Assumptions */}
          <div style={{ padding: '14px 18px', borderRadius: 10, background: '#FFFBEB', border: '1px solid #FDE68A', marginBottom: 20 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700, color: '#92400E', marginBottom: 8 }}>
              <AlertTriangle size={14} /> Ration norms used (assumptions, not yet verified)
            </div>
            {Object.entries(history.norms).map(([key, n]) => (
              <div key={key} style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>
                <strong>{n.value} {n.unit}</strong>: {n.basis}
              </div>
            ))}
            <div style={{ display: 'flex', gap: 6, fontSize: 12, color: '#475569', marginTop: 10 }}>
              <Info size={13} style={{ flexShrink: 0, marginTop: 1 }} />
              Cross-check: the average statewide Balamrutham indent (about 3,855 MT a month) works out to about 2.8 kg per child aged 6 months–3 years today, close to the 2.5 kg assumed, so these figures are the right order of magnitude. Confirm all norms with the current AP WD&CW Government Order before quoting them.
            </div>
          </div>
        </>
      )}
    </div>
  )
}
