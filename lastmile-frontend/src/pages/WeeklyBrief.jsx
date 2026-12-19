import { useEffect, useMemo, useState } from 'react'
import { Copy, MessageCircle, Download, Printer, Check, Search } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

// Render WhatsApp-style text: *bold* and line breaks.
function WhatsAppText({ text }) {
  return text.split('\n').map((line, i) => (
    <div key={i} style={{ minHeight: line ? undefined : 10 }}>
      {line.split(/(\*[^*]+\*)/g).map((part, j) =>
        part.startsWith('*') && part.endsWith('*') ? <strong key={j}>{part.slice(1, -1)}</strong> : <span key={j}>{part}</span>
      )}
    </div>
  ))
}

const COUNT_COLS = [
  ['missing_supplies', 'Missing'],
  ['receipts_pending', 'Unconfirmed'],
  ['hard_to_reach', 'Hard to reach'],
  ['locations_to_check', 'GPS checks'],
]

export default function WeeklyBrief() {
  const [projects, setProjects] = useState([])
  const [search, setSearch] = useState('')
  const [project, setProject] = useState('')
  const [lang, setLang] = useState('te')
  const [brief, setBrief] = useState(null)
  const [copied, setCopied] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api.getBriefProjects()
      .then(d => { setProjects(d.projects || []); setProject(d.projects?.[0]?.project || '') })
      .catch(e => setError(e.message || 'Could not load projects'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!project) return
    api.getProjectBrief(project)
      .then(d => { setBrief(d); setError('') })
      .catch(e => setError(e.message || 'Could not build the brief'))
  }, [project])

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return projects.filter(p => !q || p.project.toLowerCase().includes(q) || p.district.toLowerCase().includes(q)).slice(0, 60)
  }, [projects, search])

  const text = brief?.text?.[lang] || ''

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setError('Copy is blocked in this browser. Select the text and copy it manually.')
    }
  }

  const download = () => {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `weekly-brief-${brief.project.toLowerCase()}-${brief.week_of}-${lang}.txt`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  if (loading) {
    return (
      <div className="empty-state">
        <div className="loading-spinner" style={{ width: 32, height: 32, margin: '0 auto' }} />
        <p style={{ marginTop: 16 }}>Preparing weekly briefs...</p>
      </div>
    )
  }

  return (
    <div>
      <PageHeader
        title="Weekly Action Brief"
        subtitle="One short message a week for each CDPO: what to do in their project, in Telugu or English"
        tag="CDPO BRIEF"
      />
      {error && <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13 }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 20, marginBottom: 20 }}>
        {/* Projects */}
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div className="card-title">ICDS projects</div>
              <div className="card-subtitle">{projects.length} projects, most urgent first</div>
            </div>
            <label style={{ position: 'relative' }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: 10, color: '#94A3B8' }} />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Project or district" aria-label="Search projects"
                style={{ padding: '7px 10px 7px 28px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, width: 190 }} />
            </label>
          </div>
          <div style={{ overflowX: 'auto', maxHeight: 560, overflowY: 'auto' }}>
            <table className="data-table">
              <thead><tr><th>Project</th>{COUNT_COLS.map(([, l]) => <th key={l}>{l}</th>)}</tr></thead>
              <tbody>
                {shown.map(p => (
                  <tr key={p.project} onClick={() => setProject(p.project)}
                    style={{ cursor: 'pointer', background: p.project === project ? '#FFFBEB' : undefined }}>
                    <td style={{ fontWeight: 600 }}>{p.project}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{p.district}</div></td>
                    {COUNT_COLS.map(([k]) => (
                      <td key={k} style={{ color: p[k] ? (k === 'missing_supplies' ? '#991B1B' : '#0F172A') : '#CBD5E1', fontWeight: p[k] && k === 'missing_supplies' ? 700 : 400 }}>{p[k] ?? '—'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Brief */}
        <div className="card">
          <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
            <div>
              <div className="card-title">{brief ? `${brief.project} · week of ${new Date(brief.week_of).toLocaleDateString('en-IN', { dateStyle: 'medium' })}` : 'Brief'}</div>
              <div className="card-subtitle">{brief ? `${brief.total_actions} action${brief.total_actions === 1 ? '' : 's'} · ${brief.district} district` : ''}</div>
            </div>
            <div style={{ display: 'flex', borderRadius: 8, overflow: 'hidden', border: '1px solid #CBD5E1' }}>
              {[['te', 'తెలుగు'], ['en', 'English']].map(([k, l]) => (
                <button key={k} onClick={() => setLang(k)}
                  style={{ padding: '6px 14px', border: 'none', fontSize: 12, fontWeight: 700, cursor: 'pointer', background: lang === k ? '#F5A800' : '#fff', color: lang === k ? '#fff' : '#475569' }}>
                  {l}
                </button>
              ))}
            </div>
          </div>
          {brief && (
            <div className="card-body">
              <div style={{ background: '#E5DDD5', borderRadius: 12, padding: 14 }}>
                <div style={{
                  background: '#DCF8C6', borderRadius: '10px 10px 2px 10px', padding: '10px 12px', fontSize: 13, lineHeight: 1.55,
                  color: '#111B21', boxShadow: '0 1px 1px rgba(0,0,0,0.1)', fontFamily: '"Noto Sans Telugu", system-ui, sans-serif', overflowWrap: 'anywhere'
                }}>
                  <WhatsAppText text={text} />
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
                <a className="btn btn-primary" href={brief.whatsapp_url[lang]} target="_blank" rel="noopener noreferrer" style={{ fontSize: 12, padding: '8px 12px', textDecoration: 'none' }}>
                  <MessageCircle size={14} style={{ marginRight: 6 }} /> Send on WhatsApp
                </a>
                <button className="btn btn-outline" onClick={copy} style={{ fontSize: 12, padding: '8px 12px' }}>
                  {copied ? <Check size={14} style={{ marginRight: 6 }} /> : <Copy size={14} style={{ marginRight: 6 }} />} {copied ? 'Copied' : 'Copy'}
                </button>
                <button className="btn btn-outline" onClick={download} style={{ fontSize: 12, padding: '8px 12px' }}>
                  <Download size={14} style={{ marginRight: 6 }} /> Download
                </button>
                <button className="btn btn-outline" onClick={() => window.print()} style={{ fontSize: 12, padding: '8px 12px' }}>
                  <Printer size={14} style={{ marginRight: 6 }} /> Print
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
