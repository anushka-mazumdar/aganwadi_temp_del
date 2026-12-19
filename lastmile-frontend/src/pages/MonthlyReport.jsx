import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Printer, MessageCircle, Download } from 'lucide-react'
import { api } from '../services/api'

const L = {
  te: {
    title: 'నెలవారీ నివేదిక', month: 'నెల', back: 'వెనక్కి', print: 'ప్రింట్', share: 'వాట్సాప్‌లో పంపండి', csv: 'CSV',
    beneficiaries: 'లబ్ధిదారులు', children6m3: 'పిల్లలు (6 నెలలు–3 ఏళ్లు)', children3y6: 'పిల్లలు (3–6 ఏళ్లు)', pw: 'గర్భిణీలు', lm: 'బాలింతలు',
    feedingDays: 'ఆహారం అందించిన రోజులు', served: 'రోజుకు సగటు లబ్ధిదారులు', stock: 'నిల్వ రిజిస్టర్',
    item: 'ఐటమ్', opening: 'ప్రారంభ', receivedDept: 'వచ్చినది (శాఖ)', receivedOther: 'వచ్చినది (ఇతర)', used: 'వాడినది',
    expired: 'గడువు ముగిసినది', closing: 'ముగింపు', days: 'రోజులకు సరిపడా', indent: 'వచ్చే నెల ఇండెంట్',
    deliveries: 'ఈ నెల సరఫరాలు', sent: 'పంపినవి', received: 'అందినవి', status: 'స్థితి', problems: 'నివేదించిన సమస్యలు',
    noData: 'ఈ నెలకు నమోదులు లేవు', inProgress: 'నెల కొనసాగుతోంది – ఇప్పటి వరకు', none: 'లేవు',
  },
  en: {
    title: 'Monthly report', month: 'Month', back: 'Back', print: 'Print', share: 'Send on WhatsApp', csv: 'CSV',
    beneficiaries: 'Beneficiaries', children6m3: 'Children (6m–3y)', children3y6: 'Children (3–6y)', pw: 'Pregnant women', lm: 'Lactating mothers',
    feedingDays: 'Feeding days', served: 'Average beneficiaries served a day', stock: 'Stock register',
    item: 'Item', opening: 'Opening', receivedDept: 'Received (dept.)', receivedOther: 'Received (other)', used: 'Used',
    expired: 'Expired', closing: 'Closing', days: 'Days of stock', indent: "Next month's indent",
    deliveries: 'Deliveries this month', sent: 'Sent', received: 'Received', status: 'Status', problems: 'Problems reported',
    noData: 'Nothing recorded for this month', inProgress: 'Month in progress: figures so far', none: 'None',
  },
}
const ITEM_TE = { 'BS KIT': 'BS కిట్', BALAMRUTHAM: 'బాలామృతం', EGGS: 'గుడ్లు', MILK: 'పాలు', RICE: 'బియ్యం', DAL: 'పప్పు', OIL: 'నూనె' }
const CATEGORY = {
  te: { SHORT_DELIVERY: 'తక్కువ సరఫరా', NOT_DELIVERED: 'సరఫరా అందలేదు', SPOILED: 'పాడైన సరుకు', POOR_QUALITY: 'నాణ్యత లేదు', STORAGE: 'నిల్వ సమస్య', OTHER: 'ఇతర' },
  en: { SHORT_DELIVERY: 'Short delivery', NOT_DELIVERED: 'Not delivered', SPOILED: 'Spoiled / expired stock', POOR_QUALITY: 'Poor quality', STORAGE: 'Storage problem', OTHER: 'Other' },
}
const STATUS = {
  te: { DELIVERED: 'పూర్తిగా అందింది', SHORT_RECEIPT: 'తక్కువ అందింది', RECEIPT_ZERO_QTY: 'అందలేదు', UNCONFIRMED: 'నిర్ధారణ లేదు', OPEN: 'తెరిచి ఉంది', RESOLVED: 'పరిష్కరించబడింది' },
  en: { DELIVERED: 'Received in full', SHORT_RECEIPT: 'Received short', RECEIPT_ZERO_QTY: 'Not received', UNCONFIRMED: 'Not confirmed', OPEN: 'Open', RESOLVED: 'Resolved' },
}

const th = { textAlign: 'left', padding: '6px 8px', borderBottom: '2px solid #CBD5E1', fontSize: 12, color: '#475569', whiteSpace: 'nowrap' }
const td = { padding: '6px 8px', borderBottom: '1px solid #E2E8F0', fontSize: 13 }
const section = { fontSize: 15, fontWeight: 800, margin: '18px 0 6px', color: '#0F172A' }

function lastMonths(n) {
  const out = []
  const d = new Date()
  d.setDate(1)
  for (let i = 0; i < n; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`)
    d.setMonth(d.getMonth() - 1)
  }
  return out
}

export default function MonthlyReport() {
  const { awcId } = useParams()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const lang = params.get('lang') === 'en' ? 'en' : 'te'
  const recent = useMemo(() => lastMonths(6), [])
  const month = params.get('month') || recent[0]
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  // Last six months, plus any month with a delivery to this centre, newest first
  const months = [...new Set([...recent, ...(report?.delivery_months || []), month])].sort().reverse()
  const t = L[lang]
  const itemName = (it) => (lang === 'te' ? ITEM_TE[it] || it : it === 'BS KIT' ? 'BS kit' : it.charAt(0) + it.slice(1).toLowerCase())

  useEffect(() => {
    let current = true // ignore a reply that arrives after the month has changed
    api.getMonthlyReport(awcId, month)
      .then(r => { if (current) { setReport(r); setError('') } })
      .catch(e => { if (current) setError(e.message) })
    return () => { current = false }
  }, [awcId, month])

  const setParam = (k, v) => { const p = new URLSearchParams(params); p.set(k, v); setParams(p, { replace: true }) }

  // No month chosen and nothing delivered this month: open on the latest month with a delivery.
  useEffect(() => {
    const latest = report?.delivery_months?.[0]
    if (!params.get('month') && latest && !report.delivery_months.includes(month)) setParam('month', latest)
  }, [report]) // eslint-disable-line react-hooks/exhaustive-deps
  const a = report?.awc

  return (
    <div style={{ minHeight: '100vh', background: '#F8FAFC', fontFamily: '"Noto Sans Telugu", Inter, system-ui, sans-serif', padding: 12 }}>
      <div style={{ maxWidth: 820, margin: '0 auto' }}>
        <div className="no-print" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 12 }}>
          <button onClick={() => navigate(-1)} className="btn btn-outline" style={{ padding: '6px 10px', fontSize: 13 }}><ArrowLeft size={14} style={{ marginRight: 4 }} />{t.back}</button>
          <select aria-label={t.month} value={month} onChange={e => setParam('month', e.target.value)} style={{ padding: '6px 8px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}>
            {months.map(m => <option key={m} value={m}>{new Date(`${m}-01`).toLocaleString(lang === 'te' ? 'te-IN' : 'en-IN', { month: 'long', year: 'numeric' })}</option>)}
          </select>
          <div style={{ display: 'flex', borderRadius: 8, overflow: 'hidden', border: '1px solid #CBD5E1' }}>
            {[['te', 'తెలుగు'], ['en', 'English']].map(([k, l]) => (
              <button key={k} onClick={() => setParam('lang', k)} style={{ padding: '6px 12px', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', background: lang === k ? '#F59E0B' : '#fff', color: lang === k ? '#fff' : '#475569' }}>{l}</button>
            ))}
          </div>
          <div style={{ flex: 1 }} />
          {report && (
            <>
              <a className="btn btn-primary" href={report.whatsapp_url[lang]} target="_blank" rel="noopener noreferrer" style={{ padding: '6px 10px', fontSize: 13, textDecoration: 'none' }}><MessageCircle size={14} style={{ marginRight: 4 }} />{t.share}</a>
              <button className="btn btn-outline" onClick={() => window.print()} style={{ padding: '6px 10px', fontSize: 13 }}><Printer size={14} style={{ marginRight: 4 }} />{t.print}</button>
              <a className="btn btn-outline" href={api.monthlyReportCsvUrl(awcId, month)} style={{ padding: '6px 10px', fontSize: 13, textDecoration: 'none' }}><Download size={14} style={{ marginRight: 4 }} />{t.csv}</a>
            </>
          )}
        </div>

        {error && <div role="alert" style={{ padding: 12, borderRadius: 10, background: '#FEF2F2', color: '#991B1B' }}>{error}</div>}

        {report && (
          <div style={{ background: '#fff', borderRadius: 12, padding: 20, boxShadow: '0 1px 3px rgba(15,23,42,0.08)' }}>
            <div style={{ fontSize: 20, fontWeight: 800 }}>{t.title}: {a.awc_name}</div>
            <div style={{ fontSize: 13, color: '#475569' }}>
              {a.awc_id} · {a.project} · {a.sector} · {a.district} · {new Date(`${report.month}-01`).toLocaleString(lang === 'te' ? 'te-IN' : 'en-IN', { month: 'long', year: 'numeric' })}
            </div>
            {!report.period.complete && <div style={{ fontSize: 12, color: '#92400E', marginTop: 4 }}>{t.inProgress} ({report.period.as_of})</div>}

            <div style={section}>{t.beneficiaries}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
              {[[t.children6m3, a.children_6m_3y], [t.children3y6, a.children_3y_6y], [t.pw, a.pregnant_women], [t.lm, a.lactating_mothers],
                [t.feedingDays, report.feeding_days], [t.served, report.beneficiaries_served.average_per_day ?? '—']].map(([k, v]) => (
                <div key={k} style={{ border: '1px solid #E2E8F0', borderRadius: 8, padding: 8 }}>
                  <div style={{ fontSize: 11, color: '#64748B' }}>{k}</div>
                  <div style={{ fontSize: 18, fontWeight: 800 }}>{v ?? '—'}</div>
                </div>
              ))}
            </div>

            <div style={section}>{t.stock}</div>
            {report.stock.length === 0 ? <div style={{ color: '#64748B', fontSize: 13 }}>{t.noData}</div> : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr>{[t.item, t.opening, t.receivedDept, t.receivedOther, t.used, t.expired, t.closing, t.days, t.indent].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                  <tbody>
                    {report.stock.map(s => (
                      <tr key={s.item}>
                        <td style={{ ...td, fontWeight: 700 }}>{itemName(s.item)} <span style={{ fontWeight: 400, color: '#94A3B8', fontSize: 11 }}>{s.unit}</span></td>
                        <td style={td}>{s.opening ?? '—'}</td><td style={td}>{s.received_department}</td><td style={td}>{s.received_other}</td>
                        <td style={td}>{s.used}</td><td style={{ ...td, color: s.expired ? '#9A3412' : undefined }}>{s.expired}</td>
                        <td style={{ ...td, fontWeight: 700 }}>{s.closing ?? '—'}</td><td style={td}>{s.days_of_stock ?? '—'}</td><td style={td}>{s.suggested_indent ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div style={section}>{t.deliveries}</div>
            {report.deliveries.length === 0 ? <div style={{ color: '#64748B', fontSize: 13 }}>{t.none}</div> : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr>{[t.item, t.sent, t.received, t.status].map(h => <th key={h} style={th}>{h}</th>)}</tr></thead>
                <tbody>{report.deliveries.map((d, i) => (
                  <tr key={i}><td style={td}>{itemName(d.item)}</td><td style={td}>{d.dispatched}</td><td style={td}>{d.received ?? '—'}</td><td style={td}>{STATUS[lang][d.status] || d.status}</td></tr>
                ))}</tbody>
              </table>
            )}

            <div style={section}>{t.problems} ({report.issues.length})</div>
            {report.issues.length === 0 ? <div style={{ color: '#64748B', fontSize: 13 }}>{t.none}</div> : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <tbody>{report.issues.map((i, k) => (
                  <tr key={k}>
                    <td style={td}>{i.created_at.slice(0, 10)}</td>
                    <td style={td}>{CATEGORY[lang][i.category] || i.category}{i.item ? ` · ${itemName(i.item)}` : ''}</td>
                    <td style={td}>{i.note || ''}</td>
                    <td style={td}>{STATUS[lang][i.status]}{i.resolution ? `: ${i.resolution}` : ''}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 16 }}>LastMile AI · {report.generated_at.slice(0, 16).replace('T', ' ')}</div>
          </div>
        )}
      </div>
    </div>
  )
}
