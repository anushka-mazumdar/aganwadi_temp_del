import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Home, Package, AlertTriangle, MapPin, WifiOff, CloudUpload, Check, LogOut, FileText, HandHeart, Baby, Truck, X, ChevronRight, ShieldCheck, CalendarClock, Users } from 'lucide-react'
import { api } from '../services/api'

// ---------------------------------------------------------------- text (Telugu first)
const T = {
  te: {
    app: 'అంగన్‌వాడీ సహాయి', enterCode: 'మీ కేంద్రం కోడ్ నమోదు చేయండి', open: 'తెరవండి', sendCode: 'కోడ్ పంపండి', otpSent: (p) => `${p} కి 6 అంకెల కోడ్ పంపాము`,
    enterOtp: 'కోడ్ నమోదు చేయండి', login: 'లాగిన్', demoCode: 'డెమో: SMS ఇంకా అనుసంధానించలేదు. కోడ్:', relogin: 'దయచేసి మళ్ళీ లాగిన్ అవ్వండి. మీ నమోదులు ఫోన్‌లో సురక్షితంగా ఉన్నాయి.', otherCentre: 'వేరే కేంద్రం', children: 'పిల్లలు', women: 'గర్భిణీ / బాలింతలు',
    home: 'హోమ్', stock: 'నిల్వ', problem: 'సమస్య', location: 'లొకేషన్', reportTab: 'నివేదిక', thrTab: 'రేషన్',
    thrTitle: 'టేక్-హోమ్ రేషన్', benCategory: 'వర్గం', kidsTab: 'పిల్లలు', kidsTitle: 'పిల్లల ఎదుగుదల', addChild: 'బిడ్డను చేర్చండి', weigh: 'బరువు చూడండి',
    sex: 'లింగం', boy: 'అబ్బాయి', girl: 'అమ్మాయి', dob: 'పుట్టిన తేదీ', mother: 'తల్లి (ఐచ్ఛికం)', weightKg: 'బరువు (కిలో)', heightCm: 'ఎత్తు / పొడవు (సెం.మీ, ఐచ్ఛికం)',
    muac: 'MUAC (మి.మీ, ఐచ్ఛికం)', oedema: 'రెండు పాదాల వాపు', months: 'నెలలు', noKids: 'ఇంకా పిల్లలు లేరు', confirmValues: 'విలువలు సరైనవే', priorityChild: 'ప్రాధాన్యత: బిడ్డకు పోషకాహార లోపం', lastWeighed: 'చివరి బరువు', give: 'రేషన్ ఇవ్వండి', addBen: 'లబ్ధిదారుని చేర్చండి', name: 'పేరు (ఐచ్ఛికం)', phone: 'ఫోన్ నంబర్',
    consentAsk: 'ఈ వాక్యం చదివి వినిపించండి:', consentYes: 'లబ్ధిదారు అంగీకరించారు', noBen: 'ఇంకా లబ్ధిదారులు లేరు', givenTo: 'ఇచ్చినది',
    familyConfirmed: 'కుటుంబాలు నిర్ధారించినవి', disputed: 'వివాదం', awaiting: 'వేచి ఉన్నవి', noPhone: 'ఫోన్ లేదు', locCard: 'కేంద్రం లొకేషన్ నిర్ధారించండి',
    toConfirm: 'నిర్ధారించాల్సిన సరఫరాలు', none: 'నిర్ధారించాల్సిన సరఫరాలు లేవు', sent: 'పంపినవి',
    all: 'అన్నీ అందాయి', less: 'తక్కువ అందాయి', nothing: 'ఏమీ అందలేదు', howMany: 'ఎన్ని అందాయి?', save: 'నమోదు చేయండి',
    code: 'డ్రైవర్‌కు ఈ కోడ్ చెప్పండి (సరుకు లెక్కించిన తర్వాత మాత్రమే)',
    stockAlerts: 'నిల్వ హెచ్చరికలు', daysLeft: 'రోజులు మిగిలాయి', out: 'అయిపోయింది', low: 'తక్కువ', ok: 'సరిపడా',
    onHand: 'ఉన్న నిల్వ', indent: 'వచ్చే నెల ఇండెంట్', received: 'సరుకు వచ్చింది', used: 'ఈ రోజు వాడకం',
    item: 'ఐటమ్', qty: 'పరిమాణం', supplier: 'సరఫరాదారు', served: 'లబ్ధిదారులు', note: 'గమనిక', category: 'సమస్య రకం',
    report: 'సమస్య పంపండి', yourReports: 'మీ ఫిర్యాదులు', open_: 'తెరిచి ఉంది', resolved: 'పరిష్కరించబడింది',
    offline: 'ఇంటర్నెట్ లేదు. నమోదులు ఫోన్‌లో ఉంచబడ్డాయి.', waiting: 'పంపడానికి వేచి ఉన్నాయి', sendNow: 'ఇప్పుడు పంపండి',
    saved: 'నమోదు చేయబడింది', queued: 'ఫోన్‌లో ఉంచబడింది, ఇంటర్నెట్ వచ్చాక పంపబడుతుంది',
    locTitle: 'కేంద్రం లొకేషన్', locHelp: 'మీ అంగన్‌వాడీ కేంద్రం వద్ద నిలబడి ఈ బటన్ నొక్కండి.', locBtn: 'నా లొకేషన్ పంపండి',
    locDone: 'లొకేషన్ నిర్ధారించబడింది', change: 'కేంద్రం మార్చండి', plan: 'సరఫరా విధానం',
    expiry: 'గడువు తేదీ (ప్యాకెట్‌పై)', expiryTitle: 'గడువు హెచ్చరికలు', expiresOn: 'గడువు', reportIt: 'సమస్యగా పంపండి',
    today: 'ఈ రోజు', toConfirmShort: 'నిర్ధారించాలి', stockShort: 'నిల్వ', allGood: 'అన్నీ సరిపడా', quick: 'త్వరిత పనులు', centreInfo: 'కేంద్రం వివరాలు',
    locOk: 'లొకేషన్ నిర్ధారించబడింది', locPending: 'లొకేషన్ నిర్ధారించాలి', allConfirmed: 'అన్ని సరఫరాలు నిర్ధారించబడ్డాయి', stockAllOk: 'అన్ని వస్తువుల నిల్వ సరిపడా ఉంది', beneficiaries: 'లబ్ధిదారులు',
    expired: (q) => `${q} గడువు ముగిసింది. వాడవద్దు.`, willExpire: (q, d) => `${q} గడువు (${d}) లోపు వాడలేరు. సూపర్‌వైజర్‌కు తెలియజేయండి.`, useFirst: (q, n) => `${q} ముందుగా వాడండి. ${n} రోజుల్లో గడువు.`,
  },
  en: {
    app: 'Anganwadi Helper', enterCode: 'Enter your centre code', open: 'Open', sendCode: 'Send code', otpSent: (p) => `A 6-digit code was sent to ${p}`,
    enterOtp: 'Enter the code', login: 'Log in', demoCode: 'Demo: no SMS provider connected yet. Code:', relogin: 'Please log in again. Your entries are safe on this phone.', otherCentre: 'Different centre', children: 'Children', women: 'Pregnant / lactating',
    home: 'Home', stock: 'Stock', problem: 'Problem', location: 'Location', reportTab: 'Report', thrTab: 'Ration',
    thrTitle: 'Take-home ration', benCategory: 'Category', kidsTab: 'Children', kidsTitle: 'Child growth', addChild: 'Add child', weigh: 'Weigh',
    sex: 'Sex', boy: 'Boy', girl: 'Girl', dob: 'Date of birth', mother: 'Mother (optional)', weightKg: 'Weight (kg)', heightCm: 'Height / length (cm, optional)',
    muac: 'MUAC (mm, optional)', oedema: 'Swelling of both feet', months: 'months', noKids: 'No children yet', confirmValues: 'The values are correct', priorityChild: 'Priority: child is malnourished', lastWeighed: 'Last weighed', give: 'Give ration', addBen: 'Add beneficiary', name: 'Name (optional)', phone: 'Phone number',
    consentAsk: 'Read this out to the beneficiary:', consentYes: 'They agree', noBen: 'No beneficiaries yet', givenTo: 'Given',
    familyConfirmed: 'Confirmed by families', disputed: 'Disputed', awaiting: 'Awaiting', noPhone: 'No phone', locCard: 'Confirm centre location',
    toConfirm: 'Deliveries to confirm', none: 'No deliveries to confirm', sent: 'Sent',
    all: 'All received', less: 'Received less', nothing: 'Nothing received', howMany: 'How many arrived?', save: 'Save',
    code: 'Give this code to the driver (only after counting the stock)',
    stockAlerts: 'Stock alerts', daysLeft: 'days left', out: 'Out', low: 'Low', ok: 'OK',
    onHand: 'On hand', indent: "Next month's indent", received: 'Stock received', used: "Today's use",
    item: 'Item', qty: 'Quantity', supplier: 'Supplier', served: 'Beneficiaries served', note: 'Note', category: 'Problem type',
    report: 'Send problem', yourReports: 'Your reports', open_: 'Open', resolved: 'Resolved',
    offline: 'No internet. Entries are saved on this phone.', waiting: 'waiting to send', sendNow: 'Send now',
    saved: 'Saved', queued: 'Saved on the phone; will be sent when the internet is back',
    locTitle: 'Centre location', locHelp: 'Stand at your Anganwadi centre and press this button.', locBtn: 'Send my location',
    locDone: 'Location confirmed', change: 'Change centre', plan: 'Delivery plan',
    expiry: 'Expiry date (on the pack)', expiryTitle: 'Expiry alerts', expiresOn: 'Expires', reportIt: 'Report as a problem',
    today: 'Today', toConfirmShort: 'To confirm', stockShort: 'Stock', allGood: 'All good', quick: 'Quick actions', centreInfo: 'Centre details',
    locOk: 'Location confirmed', locPending: 'Location not confirmed yet', allConfirmed: 'All deliveries are confirmed', stockAllOk: 'Every item has enough stock', beneficiaries: 'Beneficiaries',
    expired: (q) => `${q} has expired. Do not use it.`, willExpire: (q, d) => `${q} will not be used before it expires (${d}). Tell your supervisor.`, useFirst: (q, n) => `Use ${q} first. Expires in ${n} days.`,
  },
}
const ITEM_TE = { 'BS KIT': 'BS కిట్', BALAMRUTHAM: 'బాలామృతం', EGGS: 'గుడ్లు', MILK: 'పాలు', RICE: 'బియ్యం', DAL: 'పప్పు', OIL: 'నూనె' }
const PLAN_TE = {
  'Standard monthly delivery': 'ప్రతి నెల సరఫరా',
  'Fortnightly deliveries': 'పదిహేను రోజులకు ఒకసారి సరఫరా',
  'Perishables in weekly lots': 'పాలు, గుడ్లు వారానికోసారి',
  'Weekly, small lots of everything': 'ప్రతి వారం, అన్నీ చిన్న మొత్తాల్లో',
}
const UNIT_TE = { kits: 'కిట్లు', kg: 'కిలో', eggs: 'గుడ్లు', litres: 'లీటర్లు', units: '' }

// ---------------------------------------------------------------- offline queue
const QKEY = 'aww-outbox-v1'
const readQ = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]') } catch { return [] } }
const writeQ = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)) } catch { /* storage unavailable */ } }
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const isNetworkError = (e) => e instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(e?.message || '')

async function send(entry) {
  return api.fieldPost(entry.path, entry.body)
}
const needsLogin = (e) => e?.status === 401 || e?.status === 403

const card = { background: '#fff', borderRadius: 14, padding: 14, boxShadow: '0 1px 3px rgba(15,23,42,0.08)', marginBottom: 12 }
const bigBtn = (bg) => ({ width: '100%', padding: '14px 12px', borderRadius: 12, border: 'none', background: bg, color: '#fff', fontSize: 16, fontWeight: 700, cursor: 'pointer' })
const input = { width: '100%', padding: '12px', borderRadius: 10, border: '1px solid #CBD5E1', fontSize: 16, marginTop: 4, boxSizing: 'border-box' }
const label = { display: 'block', fontSize: 13, fontWeight: 600, color: '#475569', marginTop: 10 }

export default function AwwApp() {
  const navigate = useNavigate()
  const [lang, setLang] = useState(() => { try { return localStorage.getItem('aww-lang') || 'te' } catch { return 'te' } })
  const [awcId, setAwcId] = useState(() => { try { return localStorage.getItem('aww-centre') || '' } catch { return '' } })
  const [token, setToken] = useState(() => {
    let tk = ''
    try { tk = localStorage.getItem('aww-token') || '' } catch { /* ignore */ }
    api.setAuthToken(tk)
    return tk
  })
  const [codeInput, setCodeInput] = useState(awcId)
  const [otp, setOtp] = useState(null)
  const [otpInput, setOtpInput] = useState('')
  const [data, setData] = useState(null)
  const [tab, setTab] = useState('home')
  const [queue, setQueue] = useState(readQ)
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')
  const [lessFor, setLessFor] = useState(null)
  const [lessQty, setLessQty] = useState('')
  const t = T[lang]
  const itemName = (it) => (lang === 'te' ? ITEM_TE[it] || it : it === 'BS KIT' ? 'BS Kit' : it.charAt(0) + it.slice(1).toLowerCase())
  const unitName = (u) => (lang === 'te' ? UNIT_TE[u] ?? u : u)

  useEffect(() => { try { localStorage.setItem('aww-lang', lang) } catch { /* ignore */ } }, [lang])

  const saveToken = useCallback((tk) => {
    api.setAuthToken(tk)
    setToken(tk)
    try { tk ? localStorage.setItem('aww-token', tk) : localStorage.removeItem('aww-token') } catch { /* ignore */ }
  }, [])

  const load = useCallback(() => {
    if (!awcId || !token) return
    api.getFieldCentre(awcId)
      .then(d => { setData(d); setError(''); try { localStorage.setItem(`aww-cache-${awcId}`, JSON.stringify(d)) } catch { /* ignore */ } })
      .catch(e => {
        if (isNetworkError(e)) {
          try { const c = localStorage.getItem(`aww-cache-${awcId}`); if (c) setData(JSON.parse(c)) } catch { /* ignore */ }
        } else if (needsLogin(e)) {
          saveToken('')
          setError(t.relogin)
        } else {
          setError(e.message)
          if (/Unknown AWC/.test(e.message)) { setAwcId(''); try { localStorage.removeItem('aww-centre') } catch { /* ignore */ } }
        }
      })
  }, [awcId, token, saveToken, t.relogin])
  useEffect(() => { load() }, [load])

  const flush = useCallback(async () => {
    if (!token) return
    let q = readQ()
    for (const entry of q.filter(x => !x.awc || x.awc === awcId)) {
      try {
        await send(entry)
        q = q.filter(x => x.body.client_id !== entry.body.client_id)
        writeQ(q)
      } catch (e) {
        if (isNetworkError(e)) break
        if (needsLogin(e)) { saveToken(''); setError(t.relogin); break }  // keep the entries until she logs in again
        q = q.filter(x => x.body.client_id !== entry.body.client_id)  // rejected by server: drop it
        writeQ(q)
      }
    }
    setQueue(readQ())
    load()
  }, [load, token, awcId, saveToken, t.relogin])

  useEffect(() => {
    const on = () => { setOnline(true); flush() }
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    // Send anything saved while offline, once the page has rendered.
    const startup = setTimeout(() => { if (readQ().length) flush() }, 0)
    return () => { clearTimeout(startup); window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [flush])

  const flash = (msg) => { setToast(msg); setTimeout(() => setToast(''), 3500) }

  // Save now, or keep on the phone if offline.
  const submit = async (path, body) => {
    const entry = { path, awc: awcId, body: { client_id: `aww-${newId()}`, ...body } }
    try {
      const res = await send(entry)
      flash(res?.warning || t.saved)
      load()
      return true
    } catch (e) {
      if (isNetworkError(e) || needsLogin(e)) {
        const q = [...readQ(), entry]
        writeQ(q); setQueue(q)
        if (needsLogin(e)) { saveToken(''); setError(t.relogin) } else { setOnline(false); flash(t.queued) }
        return true
      }
      setError(e.message)
      return false
    }
  }

  // Queued like other entries when offline; a repeat is refused by the server as already confirmed.
  const confirmDelivery = async (p, digits, qty) => {
    const ok = await submit('/receipts/ivr', { awc_id: p.awc_id, commodity: p.commodity, batch: p.batch, digits, received_qty: qty ?? null, channel: 'app' })
    if (ok) { setLessFor(null); setLessQty('') }
  }

  const requestCode = async () => {
    setError('')
    try {
      const res = await api.requestOtp(codeInput)
      setOtp(res); setOtpInput('')
    } catch (e) {
      setError(e.message)
    }
  }
  const verifyCode = async () => {
    setError('')
    try {
      const res = await api.verifyOtp(codeInput, otpInput)
      try { localStorage.setItem('aww-centre', res.awc_id) } catch { /* ignore */ }
      setAwcId(res.awc_id); saveToken(res.token); setOtp(null); setData(null)
    } catch (e) {
      setError(e.message)
    }
  }
  const logout = async () => {
    try { await api.logout() } catch { /* offline: the token is dropped locally anyway */ }
    saveToken(''); setData(null); setOtp(null)
  }

  // ---------------------------------------------------------------- log in
  if (!awcId || !token) {
    return (
      <div style={{ minHeight: '100vh', background: '#FFFBEB', padding: 16, fontFamily: '"Noto Sans Telugu", Inter, system-ui, sans-serif' }}>
        <div style={{ maxWidth: 420, margin: '40px auto' }}>
          <div style={{ fontSize: 24, fontWeight: 800, color: '#92400E', textAlign: 'center' }}>{t.app}</div>
          <div style={{ ...card, marginTop: 20 }}>
            <label style={label}>{t.enterCode}
              <input style={input} inputMode="numeric" value={codeInput} disabled={!!otp} onChange={e => setCodeInput(e.target.value.trim())} placeholder="101001" />
            </label>
            {!otp ? (
              <button style={{ ...bigBtn('#F59E0B'), marginTop: 14 }} disabled={!codeInput} onClick={requestCode}>{t.sendCode}</button>
            ) : (
              <>
                <div style={{ fontSize: 13, color: '#475569', marginTop: 10 }}>{t.otpSent(otp.sent_to)}</div>
                {otp.demo_code && (
                  <div style={{ marginTop: 8, padding: 8, borderRadius: 8, background: '#FEF3C7', fontSize: 12, color: '#92400E' }}>
                    {t.demoCode} <strong style={{ fontSize: 16, letterSpacing: 3 }}>{otp.demo_code}</strong>
                  </div>
                )}
                <label style={label}>{t.enterOtp}
                  <input style={{ ...input, letterSpacing: 6, fontSize: 22, fontWeight: 800 }} inputMode="numeric" maxLength={6} autoComplete="one-time-code"
                    value={otpInput} onChange={e => setOtpInput(e.target.value.replace(/\D/g, ''))} />
                </label>
                <button style={{ ...bigBtn('#16A34A'), marginTop: 12 }} disabled={otpInput.length !== 6} onClick={verifyCode}>{t.login}</button>
                <button onClick={() => { setOtp(null); setError('') }} style={{ marginTop: 8, border: 'none', background: 'none', color: '#92400E', fontWeight: 700, cursor: 'pointer' }}>{t.otherCentre}</button>
              </>
            )}
            {error && <div role="alert" style={{ color: '#991B1B', fontSize: 13, marginTop: 8 }}>{error}</div>}
            {queue.length > 0 && <div style={{ fontSize: 12, color: '#92400E', marginTop: 8 }}><strong>{queue.length}</strong> {t.waiting}</div>}
          </div>
          <div style={{ textAlign: 'center' }}>
            <button onClick={() => setLang(lang === 'te' ? 'en' : 'te')} style={{ border: 'none', background: 'none', color: '#92400E', fontWeight: 700, cursor: 'pointer' }}>
              {lang === 'te' ? 'English' : 'తెలుగు'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  const awc = data?.awc
  const alerts = (data?.stock || []).filter(s => s.status !== 'OK')
  const statusText = (s) => (s.status === 'OUT' ? t.out : s.status === 'LOW' ? t.low : t.ok)
  const statusColor = (s) => (s.status === 'OUT' ? '#DC2626' : s.status === 'LOW' ? '#D97706' : '#16A34A')

  return (
    <div style={{ minHeight: '100vh', background: '#F1F5F9', fontFamily: '"Noto Sans Telugu", Inter, system-ui, sans-serif', paddingBottom: 80 }}>
      {/* Header */}
      <div style={{ background: 'linear-gradient(135deg, #F59E0B 0%, #D97706 100%)', color: '#fff', padding: '16px 16px 18px', boxShadow: '0 2px 8px rgba(217,119,6,0.25)' }}>
        <div style={{ maxWidth: 520, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div style={{ width: 42, height: 42, borderRadius: 12, background: 'rgba(255,255,255,0.22)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Home size={22} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 11, opacity: 0.9, letterSpacing: 0.3 }}>{t.app}</div>
                <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{awc ? awc.awc_name : awcId}</div>
                {awc && <div style={{ fontSize: 12, opacity: 0.92 }}>{awc.awc_id} · {awc.project}</div>}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <button onClick={() => setLang(lang === 'te' ? 'en' : 'te')} style={{ border: '1px solid rgba(255,255,255,0.7)', background: 'rgba(255,255,255,0.12)', color: '#fff', borderRadius: 8, padding: '5px 9px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                {lang === 'te' ? 'EN' : 'తె'}
              </button>
              <button aria-label={t.change} title={t.change} onClick={logout}
                style={{ border: '1px solid rgba(255,255,255,0.7)', background: 'rgba(255,255,255,0.12)', color: '#fff', borderRadius: 8, padding: '5px 8px', cursor: 'pointer', display: 'flex' }}><LogOut size={16} /></button>
            </div>
          </div>
          {awc && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, marginTop: 14 }}>
              {[[Users, awc.children, t.children], [HandHeart, awc.women, t.women], [Truck, data?.pending_deliveries?.length ?? 0, t.toConfirmShort]].map(([Icon, n, l]) => (
                <div key={l} style={{ background: 'rgba(255,255,255,0.18)', borderRadius: 12, padding: '8px 10px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 20, fontWeight: 800 }}><Icon size={16} />{n ?? '--'}</div>
                  <div style={{ fontSize: 11, opacity: 0.95, lineHeight: 1.25 }}>{l}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div style={{ maxWidth: 520, margin: '0 auto', padding: 12 }}>
        {(!online || queue.length > 0) && (
          <div style={{ ...card, background: '#FEF3C7', display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            {online ? <CloudUpload size={18} /> : <WifiOff size={18} />}
            <div style={{ flex: 1 }}>{!online && <div>{t.offline}</div>}{queue.length > 0 && <div><strong>{queue.length}</strong> {t.waiting}</div>}</div>
            {queue.length > 0 && <button onClick={flush} style={{ border: 'none', background: '#92400E', color: '#fff', borderRadius: 8, padding: '6px 10px', fontWeight: 700, cursor: 'pointer' }}>{t.sendNow}</button>}
          </div>
        )}
        {error && (
          <div role="alert" style={{ ...card, background: '#FFF7ED', border: '1px solid #FED7AA', color: '#9A3412', fontSize: 14, display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ flex: 1 }}>{error}</div>
            <button aria-label="Close" onClick={() => setError('')} style={{ border: 'none', background: 'none', color: '#9A3412', cursor: 'pointer', padding: 0, display: 'flex' }}><X size={18} /></button>
          </div>
        )}

        {/* HOME */}
        {tab === 'home' && data && (
          <>
            {/* Today at a glance */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
              {[
                { icon: Truck, label: t.toConfirmShort, value: data.pending_deliveries.length, tone: data.pending_deliveries.length ? 'warn' : 'ok', go: null },
                { icon: Package, label: t.stockShort, value: alerts.length ? `${alerts.length} ${alerts.some(x => x.status === 'OUT') ? t.out : t.low}` : t.allGood, tone: alerts.length ? 'warn' : 'ok', go: 'stock' },
              ].map(({ icon: Icon, label: l, value, tone, go }) => (
                <button key={l} onClick={() => go && setTab(go)} style={{ ...card, marginBottom: 0, border: 'none', textAlign: 'left', cursor: go ? 'pointer' : 'default', display: 'flex', gap: 10, alignItems: 'center', fontFamily: 'inherit' }}>
                  <div style={{ width: 38, height: 38, borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                    background: tone === 'ok' ? '#DCFCE7' : '#FEF3C7', color: tone === 'ok' ? '#15803D' : '#B45309' }}><Icon size={20} /></div>
                  <div>
                    <div style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>{l}</div>
                    <div style={{ fontSize: 17, fontWeight: 800, color: '#0F172A' }}>{value}</div>
                  </div>
                </button>
              ))}
            </div>

            {/* Deliveries */}
            <div style={card}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Truck size={18} color="#D97706" />
                <div style={{ fontSize: 16, fontWeight: 800, flex: 1 }}>{t.toConfirm}</div>
                {data.pending_deliveries.length > 0 && <span style={{ background: '#FEF3C7', color: '#B45309', borderRadius: 999, padding: '2px 10px', fontSize: 12, fontWeight: 800 }}>{data.pending_deliveries.length}</span>}
              </div>
              {data.pending_deliveries.length === 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#15803D', fontSize: 14, fontWeight: 600, padding: '8px 0 2px' }}>
                  <ShieldCheck size={18} /> {t.allConfirmed}
                </div>
              )}
              {data.pending_deliveries.map(p => (
                <div key={p.delivery_id} style={{ border: '1px solid #E2E8F0', borderRadius: 12, padding: 12, marginTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                    <div style={{ fontSize: 16, fontWeight: 800 }}>{itemName(p.commodity)}</div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: '#475569' }}>{t.sent}: {p.dispatched_qty}</div>
                  </div>
                  <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{p.month} · {p.supplier}</div>
                  <div style={{ margin: '12px 0', padding: '10px 12px', borderRadius: 12, background: 'linear-gradient(135deg, #EEF2FF, #E0E7FF)', textAlign: 'center', border: '1px dashed #A5B4FC' }}>
                    <div style={{ fontSize: 12, color: '#3730A3', fontWeight: 600 }}>{t.code}</div>
                    <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: 8, color: '#312E81', fontVariantNumeric: 'tabular-nums' }}>{p.handshake_code}</div>
                  </div>
                  {lessFor === p.delivery_id ? (
                    <div>
                      <label style={label}>{t.howMany}
                        <input style={input} type="number" inputMode="numeric" min="0" max={p.dispatched_qty - 1} value={lessQty} onChange={e => setLessQty(e.target.value)} />
                      </label>
                      <button style={{ ...bigBtn('#D97706'), marginTop: 10 }} disabled={lessQty === ''} onClick={() => confirmDelivery(p, '2', Number(lessQty))}>{t.save}</button>
                    </div>
                  ) : (
                    <div style={{ display: 'grid', gap: 8 }}>
                      <button style={bigBtn('#16A34A')} onClick={() => confirmDelivery(p, '1')}>{t.all}</button>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <button style={{ ...bigBtn('#fff'), color: '#B45309', border: '1.5px solid #F59E0B', fontSize: 14 }} onClick={() => { setLessFor(p.delivery_id); setLessQty('') }}>{t.less}</button>
                        <button style={{ ...bigBtn('#fff'), color: '#B91C1C', border: '1.5px solid #FCA5A5', fontSize: 14 }} onClick={() => confirmDelivery(p, '3')}>{t.nothing}</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {data.alerts?.length > 0 && (
              <div style={{ ...card, borderLeft: '5px solid #9E571B' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <CalendarClock size={18} color="#9E571B" />
                  <div style={{ fontSize: 16, fontWeight: 800 }}>{t.expiryTitle}</div>
                </div>
                {data.alerts.map(a => {
                  const q = `${itemName(a.item)} ${a.status === 'WILL_EXPIRE_UNUSED' ? a.at_risk_qty : a.remaining} ${unitName(a.unit)}`
                  const msg = a.status === 'EXPIRED' ? t.expired(q) : a.status === 'WILL_EXPIRE_UNUSED' ? t.willExpire(q, a.expiry_date) : t.useFirst(q, a.days_to_expiry)
                  return (
                    <div key={a.batch_id} style={{ borderTop: '1px solid #F1F5F9', padding: '8px 0' }}>
                      <div style={{ fontSize: 14, fontWeight: 700, color: a.status === 'EXPIRED' ? '#991B1B' : '#7C2D12' }}>{msg}</div>
                      {a.status !== 'USE_FIRST' && (
                        <button onClick={() => submit(`/field/centre/${data.awc.awc_id}/issue`, {
                          category: 'SPOILED', item: a.item,
                          note: `${a.status === 'EXPIRED' ? 'Expired' : 'Will expire unused'}: ${a.status === 'EXPIRED' ? a.remaining : a.at_risk_qty} ${a.unit}, expiry ${a.expiry_date}`,
                        })} style={{ marginTop: 6, border: '1px solid #9E571B', background: '#fff', color: '#7C2D12', borderRadius: 8, padding: '6px 10px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>
                          {t.reportIt}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* Stock */}
            <div style={card}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                <Package size={18} color="#D97706" />
                <div style={{ fontSize: 16, fontWeight: 800, flex: 1 }}>{t.stockAlerts}</div>
                <button onClick={() => setTab('stock')} style={{ border: 'none', background: 'none', color: '#B45309', fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'flex', alignItems: 'center', fontFamily: 'inherit' }}>{t.stock}<ChevronRight size={16} /></button>
              </div>
              {alerts.length === 0 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#15803D', fontSize: 14, fontWeight: 600, padding: '4px 0' }}>
                  <Check size={18} /> {t.stockAllOk}
                </div>
              ) : alerts.map(s => (
                <div key={s.item} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '8px 0', borderTop: '1px solid #F1F5F9' }}>
                  <span style={{ fontWeight: 700 }}>{itemName(s.item)}</span>
                  <span style={{ background: s.status === 'OUT' ? '#FEE2E2' : '#FEF3C7', color: statusColor(s), fontWeight: 800, fontSize: 12, borderRadius: 999, padding: '3px 10px' }}>
                    {s.status === 'OUT' ? t.out : `${s.days_left} ${t.daysLeft}`}
                  </span>
                </div>
              ))}
            </div>

            {/* Quick actions */}
            <div style={{ fontSize: 13, fontWeight: 800, color: '#475569', margin: '4px 2px 8px', textTransform: 'uppercase', letterSpacing: 0.4 }}>{t.quick}</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 12 }}>
              {[['stock', Package, t.received, '#FEF3C7', '#B45309'], ['thr', HandHeart, t.give, '#FCE7F3', '#BE185D'], ['kids', Baby, t.weigh, '#E0F2FE', '#0369A1'], ['problem', AlertTriangle, t.problem, '#FEE2E2', '#B91C1C']].map(([k, Icon, l, bg, fg]) => (
                <button key={k} onClick={() => setTab(k)} style={{ ...card, marginBottom: 0, border: 'none', cursor: 'pointer', padding: '12px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, fontFamily: 'inherit' }}>
                  <div style={{ width: 40, height: 40, borderRadius: 12, background: bg, color: fg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon size={20} /></div>
                  <div style={{ fontSize: 11.5, fontWeight: 700, color: '#334155', textAlign: 'center', lineHeight: 1.25 }}>{l}</div>
                </button>
              ))}
            </div>

            {/* Centre details */}
            <div style={card}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#475569', marginBottom: 6, textTransform: 'uppercase', letterSpacing: 0.4 }}>{t.centreInfo}</div>
              <button onClick={() => !data.location_confirmed && setTab('location')} style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0', border: 'none', borderBottom: data.delivery_plan ? '1px solid #F1F5F9' : 'none', background: 'none', cursor: data.location_confirmed ? 'default' : 'pointer', textAlign: 'left', fontFamily: 'inherit' }}>
                <MapPin size={18} color={data.location_confirmed ? '#15803D' : '#2563EB'} />
                <span style={{ flex: 1, fontSize: 14, fontWeight: 700, color: data.location_confirmed ? '#15803D' : '#1D4ED8' }}>{data.location_confirmed ? t.locOk : t.locCard}</span>
                {!data.location_confirmed && <ChevronRight size={18} color="#94A3B8" />}
              </button>
              {data.delivery_plan && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 0 2px' }}>
                  <CalendarClock size={18} color="#64748B" />
                  <span style={{ fontSize: 14, color: '#334155' }}><strong>{t.plan}:</strong> {lang === 'te' ? PLAN_TE[data.delivery_plan.label] || data.delivery_plan.label : data.delivery_plan.label}</span>
                </div>
              )}
            </div>
          </>
        )}

        {/* STOCK */}
        {tab === 'stock' && data && <StockTab data={data} t={t} itemName={itemName} unitName={unitName} statusText={statusText} statusColor={statusColor} submit={submit} />}

        {/* PROBLEM */}
        {tab === 'problem' && data && <ProblemTab data={data} t={t} lang={lang} itemName={itemName} submit={submit} />}

        {/* LOCATION */}
        {tab === 'location' && data && <LocationTab data={data} t={t} onDone={() => { flash(t.locDone); load() }} setError={setError} />}

        {/* TAKE-HOME RATION */}
        {tab === 'thr' && data && <ThrTab data={data} t={t} lang={lang} itemName={itemName} unitName={unitName} submit={submit} />}

        {/* CHILD GROWTH */}
        {tab === 'kids' && data && <GrowthTab data={data} t={t} lang={lang} submit={submit} />}

        {!data && !error && <div style={{ textAlign: 'center', color: '#64748B', marginTop: 40 }}>…</div>}
      </div>

      {toast && <div role="status" style={{ position: 'fixed', bottom: 76, left: 12, right: 12, maxWidth: 496, margin: '0 auto', background: '#0F172A', color: '#fff', padding: '12px 14px', borderRadius: 10, fontSize: 14, textAlign: 'center' }}>{toast}</div>}

      {/* Bottom tabs */}
      <nav style={{ position: 'fixed', bottom: 0, left: 0, right: 0, background: '#fff', borderTop: '1px solid #E2E8F0', display: 'flex', justifyContent: 'center' }}>
        <div style={{ display: 'flex', width: '100%', maxWidth: 520 }}>
          {[['home', Home, t.home], ['stock', Package, t.stock], ['thr', HandHeart, t.thrTab], ['kids', Baby, t.kidsTab], ['problem', AlertTriangle, t.problem], ['report', FileText, t.reportTab]].map(([k, Icon, l]) => (
            <button key={k} onClick={() => (k === 'report' ? navigate(`/report/${awcId}?lang=${lang}`) : setTab(k))} style={{ flex: 1, padding: '10px 0 12px', border: 'none', background: 'none', color: tab === k ? '#D97706' : '#64748B', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
              <Icon size={20} style={{ display: 'block', margin: '0 auto 2px' }} />{l}
              {k === 'home' && data?.pending_deliveries?.length > 0 && <span style={{ marginLeft: 4, background: '#DC2626', color: '#fff', borderRadius: 999, padding: '0 6px', fontSize: 11 }}>{data.pending_deliveries.length}</span>}
            </button>
          ))}
        </div>
      </nav>
    </div>
  )
}

function StockTab({ data, t, itemName, unitName, statusText, statusColor, submit }) {
  const [form, setForm] = useState('used')
  const [item, setItem] = useState(data.items.includes('EGGS') ? 'EGGS' : data.items[0])
  const [qty, setQty] = useState('')
  const [extra, setExtra] = useState('')
  const [expiry, setExpiry] = useState('')
  const today = new Date().toISOString().slice(0, 10)
  const save = async () => {
    const body = form === 'used'
      ? { item, qty: Number(qty), beneficiaries_served: extra === '' ? null : Number(extra), entry_date: today }
      : { item, qty: Number(qty), source: extra || null, entry_date: today, expiry_date: expiry || null }
    if (await submit(`/field/centre/${data.awc.awc_id}/${form === 'used' ? 'usage' : 'stock-in'}`, body)) { setQty(''); setExtra(''); setExpiry('') }
  }
  const batchesFor = (it) => (data.batches || []).filter(b => b.item === it && b.expiry_date)
  return (
    <>
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>{t.stock}</div>
        {data.stock.length === 0 && <div style={{ color: '#64748B' }}>—</div>}
        {data.stock.map(s => (
          <div key={s.item} style={{ borderTop: '1px solid #F1F5F9', padding: '8px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <strong>{itemName(s.item)}</strong>
              <span style={{ color: statusColor(s), fontWeight: 700 }}>{statusText(s)}{s.days_left != null && s.status !== 'OUT' ? ` · ${s.days_left} ${t.daysLeft}` : ''}</span>
            </div>
            <div style={{ fontSize: 13, color: '#475569' }}>
              {t.onHand}: <strong>{s.on_hand} {unitName(s.unit)}</strong>
              {s.suggested_indent != null && <> · {t.indent}: <strong>{s.suggested_indent} {unitName(s.unit)}</strong></>}
              {batchesFor(s.item).map(b => (
                <div key={b.batch_id} style={{ fontSize: 12, color: b.status === 'OK' ? '#64748B' : '#7C2D12' }}>
                  {b.remaining} {unitName(b.unit)} · {t.expiresOn} {b.expiry_date}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div style={card}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {[['used', t.used], ['received', t.received]].map(([k, l]) => (
            <button key={k} onClick={() => setForm(k)} style={{ padding: 10, borderRadius: 10, border: '1px solid #F59E0B', background: form === k ? '#F59E0B' : '#fff', color: form === k ? '#fff' : '#92400E', fontWeight: 700, cursor: 'pointer' }}>{l}</button>
          ))}
        </div>
        <label style={label}>{t.item}
          <select style={input} value={item} onChange={e => setItem(e.target.value)}>
            {data.items.map(i => <option key={i} value={i}>{itemName(i)}</option>)}
          </select>
        </label>
        <label style={label}>{t.qty} ({unitName(data.units[item] || 'units')})
          <input style={input} type="number" inputMode="decimal" min="0" value={qty} onChange={e => setQty(e.target.value)} />
        </label>
        <label style={label}>{form === 'used' ? t.served : t.supplier}
          <input style={input} type={form === 'used' ? 'number' : 'text'} inputMode={form === 'used' ? 'numeric' : 'text'} value={extra} onChange={e => setExtra(e.target.value)} />
        </label>
        {form === 'received' && (
          <label style={label}>{t.expiry}
            <input style={input} type="date" min={today} value={expiry} onChange={e => setExpiry(e.target.value)} />
          </label>
        )}
        <button style={{ ...bigBtn('#16A34A'), marginTop: 12 }} disabled={!qty || Number(qty) <= 0} onClick={save}>{t.save}</button>
      </div>
    </>
  )
}

function ProblemTab({ data, t, lang, itemName, submit }) {
  const [category, setCategory] = useState('SHORT_DELIVERY')
  const [item, setItem] = useState('')
  const [note, setNote] = useState('')
  const save = async () => {
    if (await submit(`/field/centre/${data.awc.awc_id}/issue`, { category, item: item || null, note: note || null })) { setNote(''); setItem('') }
  }
  return (
    <>
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>{t.problem}</div>
        <label style={label}>{t.category}
          <select style={input} value={category} onChange={e => setCategory(e.target.value)}>
            {data.issue_categories.map(c => <option key={c.code} value={c.code}>{lang === 'te' ? c.te : c.en}</option>)}
          </select>
        </label>
        <label style={label}>{t.item}
          <select style={input} value={item} onChange={e => setItem(e.target.value)}>
            <option value="">—</option>
            {data.items.map(i => <option key={i} value={i}>{itemName(i)}</option>)}
          </select>
        </label>
        <label style={label}>{t.note}
          <textarea style={{ ...input, minHeight: 80 }} maxLength={500} value={note} onChange={e => setNote(e.target.value)} />
        </label>
        <button style={{ ...bigBtn('#DC2626'), marginTop: 12 }} onClick={save}>{t.report}</button>
      </div>
      {data.issues.length > 0 && (
        <div style={card}>
          <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>{t.yourReports}</div>
          {data.issues.map(i => {
            const c = data.issue_categories.find(x => x.code === i.category)
            return (
              <div key={i.id} style={{ borderTop: '1px solid #F1F5F9', padding: '6px 0', fontSize: 13 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{c ? (lang === 'te' ? c.te : c.en) : i.category}</strong>
                  <span style={{ color: i.status === 'OPEN' ? '#D97706' : '#16A34A', fontWeight: 700 }}>{i.status === 'OPEN' ? t.open_ : t.resolved}</span>
                </div>
                <div style={{ color: '#64748B' }}>{i.created_at.slice(0, 10)}{i.note ? ` · ${i.note}` : ''}{i.resolution ? ` → ${i.resolution}` : ''}</div>
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}

function ThrTab({ data, t, lang, itemName, unitName, submit }) {
  const thr = data.thr
  const [giving, setGiving] = useState(null)
  const [item, setItem] = useState(thr.items.includes('BALAMRUTHAM') ? 'BALAMRUTHAM' : thr.items[0])
  const [qty, setQty] = useState('')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ category: 'LACTATING', label: '', phone: '', consent: false })
  const today = new Date().toISOString().slice(0, 10)
  const s = thr.summary
  const give = async (b) => {
    if (await submit(`/thr/distribute/${data.awc.awc_id}`, { beneficiary_id: b.id, item, qty: Number(qty), given_on: today })) { setGiving(null); setQty('') }
  }
  const add = async () => {
    const body = { category: form.category, label: form.label || null, phone: form.phone || null, consent: form.consent }
    if (await submit(`/thr/beneficiaries/${data.awc.awc_id}`, body)) { setAdding(false); setForm({ category: 'LACTATING', label: '', phone: '', consent: false }) }
  }
  return (
    <>
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>{t.thrTitle}</div>
        {s.given > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, marginTop: 10, textAlign: 'center' }}>
            {[[t.givenTo, s.given, '#334155'], [t.familyConfirmed, s.confirmed, '#16A34A'], [t.disputed, s.disputed, '#B91C1C'], [t.awaiting, s.awaiting, '#B45309']].map(([l, v, c]) => (
              <div key={l} style={{ background: '#F8FAFC', borderRadius: 8, padding: 6 }}>
                <div style={{ fontSize: 18, fontWeight: 800, color: c }}>{v}</div>
                <div style={{ fontSize: 10, color: '#64748B' }}>{l}</div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div style={card}>
        {thr.beneficiaries.length === 0 && <div style={{ color: '#64748B' }}>{t.noBen}</div>}
        {thr.beneficiaries.map(b => (
          <div key={b.id} style={{ borderTop: '1px solid #F1F5F9', padding: '10px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700 }}>{b.label || (lang === 'te' ? b.category_te : b.category_label)}</div>
                <div style={{ fontSize: 12, color: '#64748B' }}>{lang === 'te' ? b.category_te : b.category_label} · {b.phone || t.noPhone}</div>
                {b.priority_child && <div style={{ fontSize: 12, fontWeight: 700, color: '#B91C1C', marginTop: 2 }}>{t.priorityChild}</div>}
              </div>
              <button onClick={() => { setGiving(giving === b.id ? null : b.id); setQty('') }}
                style={{ border: 'none', background: '#16A34A', color: '#fff', borderRadius: 10, padding: '8px 12px', fontWeight: 700, cursor: 'pointer' }}>{t.give}</button>
            </div>
            {giving === b.id && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                <select style={input} value={item} onChange={e => setItem(e.target.value)} aria-label={t.item}>
                  {thr.items.map(i => <option key={i} value={i}>{itemName(i)}</option>)}
                </select>
                <input style={input} type="number" inputMode="decimal" min="0" placeholder={`${t.qty} (${unitName(data.units[item] || 'units')})`} value={qty} onChange={e => setQty(e.target.value)} aria-label={t.qty} />
                <button style={{ ...bigBtn('#16A34A'), gridColumn: '1 / -1' }} disabled={!qty || Number(qty) <= 0} onClick={() => give(b)}>{t.save}</button>
              </div>
            )}
          </div>
        ))}
      </div>
      <div style={card}>
        {!adding ? (
          <button style={bigBtn('#2563EB')} onClick={() => setAdding(true)}>{t.addBen}</button>
        ) : (
          <>
            <div style={{ fontSize: 15, fontWeight: 800 }}>{t.addBen}</div>
            <label style={label}>{t.benCategory}
              <select style={input} value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))}>
                {thr.categories.map(c => <option key={c.code} value={c.code}>{lang === 'te' ? c.te : c.en}</option>)}
              </select>
            </label>
            <label style={label}>{t.name}<input style={input} value={form.label} maxLength={60} onChange={e => setForm(f => ({ ...f, label: e.target.value }))} /></label>
            <label style={label}>{t.phone}<input style={input} type="tel" inputMode="numeric" maxLength={10} value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value.replace(/\D/g, '') }))} /></label>
            {form.phone && (
              <div style={{ marginTop: 10, padding: 10, borderRadius: 10, background: '#EFF6FF', fontSize: 13 }}>
                <div style={{ fontWeight: 700, color: '#1E3A8A' }}>{t.consentAsk}</div>
                <div style={{ marginTop: 4 }}>{thr.consent_text[lang]}</div>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8, fontWeight: 700 }}>
                  <input type="checkbox" checked={form.consent} onChange={e => setForm(f => ({ ...f, consent: e.target.checked }))} style={{ width: 20, height: 20 }} /> {t.consentYes}
                </label>
              </div>
            )}
            <button style={{ ...bigBtn('#2563EB'), marginTop: 12 }} disabled={Boolean(form.phone) && (form.phone.length !== 10 || !form.consent)} onClick={add}>{t.save}</button>
          </>
        )}
      </div>
    </>
  )
}

const GROWTH_COLOR = { SAM: '#B91C1C', MAM: '#C2410C', SEVERELY_UNDERWEIGHT: '#B91C1C', UNDERWEIGHT: '#C2410C', FALTERING: '#B45309',
  SEVERELY_STUNTED: '#B45309', STUNTED: '#B45309', NORMAL: '#15803D', NOT_MEASURED: '#64748B' }

function GrowthTab({ data, t, lang, submit }) {
  const g = data.growth
  const [weighing, setWeighing] = useState(null)
  const [m, setM] = useState({ weight: '', height: '', muac: '', oedema: false, confirm: false })
  const [adding, setAdding] = useState(false)
  const [kid, setKid] = useState({ label: '', sex: 'F', dob: '', mother: '' })
  const today = new Date().toISOString().slice(0, 10)
  const save = async (c) => {
    const ok = await submit(`/growth/measure/${data.awc.awc_id}`, {
      child_id: c.id, measured_on: today, weight_kg: Number(m.weight), height_cm: m.height ? Number(m.height) : null,
      muac_mm: m.muac ? Number(m.muac) : null, oedema: m.oedema, confirm_unusual: m.confirm,
    })
    if (ok) { setWeighing(null); setM({ weight: '', height: '', muac: '', oedema: false, confirm: false }) }
  }
  const add = async () => {
    const ok = await submit(`/growth/children/${data.awc.awc_id}`, { label: kid.label || null, sex: kid.sex, dob: kid.dob, mother_beneficiary_id: kid.mother ? Number(kid.mother) : null })
    if (ok) { setAdding(false); setKid({ label: '', sex: 'F', dob: '', mother: '' }) }
  }
  const counts = g.summary.by_status
  if (g.available === false) {
    return (
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>{t.kidsTitle}</div>
        <div style={{ color: '#64748B', marginTop: 8, fontSize: 14 }}>
          {lang === 'te' ? 'విభాగం నుండి ఇంకా డేటా రాలేదు: పిల్లల ఎదుగుదల రికార్డులు ఇంకా పంచుకోలేదు.' : g.reason}
        </div>
      </div>
    )
  }
  return (
    <>
      <div style={card}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>{t.kidsTitle}</div>
        {g.summary.children > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
            {['SAM', 'MAM', 'SEVERELY_UNDERWEIGHT', 'UNDERWEIGHT', 'FALTERING', 'STUNTED', 'NORMAL'].filter(s => counts[s]).map(s => {
              const c = g.children.find(k => k.status === s)
              return <span key={s} style={{ fontSize: 12, fontWeight: 700, padding: '3px 8px', borderRadius: 999, background: '#F8FAFC', color: GROWTH_COLOR[s] }}>{lang === 'te' ? c?.status_te : c?.status_en}: {counts[s]}</span>
            })}
          </div>
        )}
      </div>
      <div style={card}>
        {g.children.length === 0 && <div style={{ color: '#64748B' }}>{t.noKids}</div>}
        {g.children.map(c => (
          <div key={c.id} style={{ borderTop: '1px solid #F1F5F9', padding: '10px 0' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
              <div>
                <div style={{ fontWeight: 700 }}>{c.label || '—'} <span style={{ fontWeight: 400, fontSize: 12, color: '#64748B' }}>{c.sex === 'M' ? t.boy : t.girl} · {Math.floor(c.age_months)} {t.months}</span></div>
                <div style={{ fontSize: 13, fontWeight: 700, color: GROWTH_COLOR[c.status] }}>{lang === 'te' ? c.status_te : c.status_en}</div>
                {c.status !== 'NORMAL' && <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{lang === 'te' ? c.action_te : c.action_en}</div>}
                {c.latest && <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{t.lastWeighed}: {c.latest.weight_kg} kg · {c.latest.measured_on}</div>}
              </div>
              <button onClick={() => { setWeighing(weighing === c.id ? null : c.id); setM({ weight: '', height: '', muac: '', oedema: false, confirm: false }) }}
                style={{ border: 'none', background: '#2563EB', color: '#fff', borderRadius: 10, padding: '8px 12px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>{t.weigh}</button>
            </div>
            {weighing === c.id && (
              <div style={{ marginTop: 8 }}>
                <label style={label}>{t.weightKg}<input style={input} type="number" inputMode="decimal" step="0.1" value={m.weight} onChange={e => setM(v => ({ ...v, weight: e.target.value }))} /></label>
                <label style={label}>{t.heightCm}<input style={input} type="number" inputMode="decimal" step="0.1" value={m.height} onChange={e => setM(v => ({ ...v, height: e.target.value }))} /></label>
                <label style={label}>{t.muac}<input style={input} type="number" inputMode="numeric" value={m.muac} onChange={e => setM(v => ({ ...v, muac: e.target.value }))} /></label>
                <label style={{ ...label, display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={m.oedema} onChange={e => setM(v => ({ ...v, oedema: e.target.checked }))} style={{ width: 20, height: 20 }} />{t.oedema}</label>
                <label style={{ ...label, display: 'flex', gap: 8, alignItems: 'center', fontWeight: 400 }}><input type="checkbox" checked={m.confirm} onChange={e => setM(v => ({ ...v, confirm: e.target.checked }))} />{t.confirmValues}</label>
                <button style={{ ...bigBtn('#2563EB'), marginTop: 10 }} disabled={!m.weight || Number(m.weight) <= 0} onClick={() => save(c)}>{t.save}</button>
              </div>
            )}
          </div>
        ))}
      </div>
      <div style={card}>
        {!adding ? <button style={bigBtn('#2563EB')} onClick={() => setAdding(true)}>{t.addChild}</button> : (
          <>
            <div style={{ fontSize: 15, fontWeight: 800 }}>{t.addChild}</div>
            <label style={label}>{t.name}<input style={input} value={kid.label} maxLength={60} onChange={e => setKid(k => ({ ...k, label: e.target.value }))} /></label>
            <label style={label}>{t.sex}
              <select style={input} value={kid.sex} onChange={e => setKid(k => ({ ...k, sex: e.target.value }))}><option value="F">{t.girl}</option><option value="M">{t.boy}</option></select>
            </label>
            <label style={label}>{t.dob}<input style={input} type="date" max={today} value={kid.dob} onChange={e => setKid(k => ({ ...k, dob: e.target.value }))} /></label>
            <label style={label}>{t.mother}
              <select style={input} value={kid.mother} onChange={e => setKid(k => ({ ...k, mother: e.target.value }))}>
                <option value="">—</option>
                {data.thr.beneficiaries.map(b => <option key={b.id} value={b.id}>{b.label || (lang === 'te' ? b.category_te : b.category_label)} · {b.phone || t.noPhone}</option>)}
              </select>
            </label>
            <button style={{ ...bigBtn('#2563EB'), marginTop: 12 }} disabled={!kid.dob} onClick={add}>{t.save}</button>
          </>
        )}
      </div>
    </>
  )
}

function LocationTab({ data, t, onDone, setError }) {
  const [busy, setBusy] = useState(false)
  const share = () => {
    if (!navigator.geolocation) return setError('GPS not available')
    setBusy(true)
    navigator.geolocation.getCurrentPosition(async pos => {
      try {
        const res = await api.reportLocation({ awc_id: data.awc.awc_id, lat: pos.coords.latitude, lon: pos.coords.longitude, accuracy_m: pos.coords.accuracy, channel: 'web' })
        if (res.status === 'RETAKE') setError(res.message_te || res.message)
        else onDone()
      } catch (e) {
        setError(e.message)
      } finally {
        setBusy(false)
      }
    }, err => { setBusy(false); setError(err.message) }, { enableHighAccuracy: true, timeout: 20000 })
  }
  return (
    <div style={card}>
      <div style={{ fontSize: 16, fontWeight: 800 }}>{t.locTitle}</div>
      {data.location_confirmed ? (
        <div style={{ color: '#16A34A', fontWeight: 700, marginTop: 10 }}><Check size={16} /> {t.locDone}</div>
      ) : (
        <>
          <div style={{ fontSize: 14, color: '#475569', margin: '10px 0' }}>{t.locHelp}</div>
          <button style={bigBtn('#2563EB')} disabled={busy} onClick={share}>{busy ? '…' : t.locBtn}</button>
        </>
      )}
    </div>
  )
}
