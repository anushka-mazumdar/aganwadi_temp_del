import { useCallback, useEffect, useState } from 'react'
import { Database, Upload, FileDown, CheckCircle, AlertTriangle, XCircle, RotateCcw, Info } from 'lucide-react'
import { api } from '../services/api'
import PageHeader from '../components/PageHeader'

const fmt = (n) => (n == null ? '--' : Number(n).toLocaleString('en-IN'))
const when = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '--')
const backupLabel = (name) => {
  const m = name.match(/(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.csv$/)
  return m ? `${m[3]}-${m[2]}-${m[1]} ${m[4]}:${m[5]}` : name
}

function IssueTable({ title, items, tone }) {
  const [open, setOpen] = useState(tone === 'error')
  if (!items.length) return null
  const color = tone === 'error' ? '#991B1B' : '#92400E'
  return (
    <div style={{ marginTop: 10 }}>
      <button onClick={() => setOpen(o => !o)} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontWeight: 700, fontSize: 13, color }}>
        {open ? '▾' : '▸'} {title}
      </button>
      {open && (
        <div style={{ maxHeight: 220, overflowY: 'auto', marginTop: 6, border: '1px solid #E2E8F0', borderRadius: 8 }}>
          <table className="data-table">
            <thead><tr><th style={{ width: 70 }}>Row</th><th>Problem</th></tr></thead>
            <tbody>{items.map((e, i) => <tr key={i}><td>{e.row || '--'}</td><td style={{ fontSize: 12 }}>{e.message}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  )
}

export default function DataManager() {
  const [health, setHealth] = useState(null)
  const [datasets, setDatasets] = useState([])
  const [dataset, setDataset] = useState('deliveries')
  const [file, setFile] = useState(null)
  const [report, setReport] = useState(null)
  const [mode, setMode] = useState('append')
  const [skipInvalid, setSkipInvalid] = useState(false)
  const [busy, setBusy] = useState('')
  const [message, setMessage] = useState(null)
  const [error, setError] = useState('')

  const refresh = useCallback(() => {
    Promise.all([api.getDataHealth(), api.getDatasets()])
      .then(([h, d]) => { setHealth(h); setDatasets(d.datasets || []) })
      .catch(e => setError(e.message || 'Could not load data status'))
  }, [])
  useEffect(() => { refresh() }, [refresh])

  const spec = datasets.find(d => d.id === dataset)

  const validate = async () => {
    if (!file) return
    setBusy('validate'); setError(''); setMessage(null); setReport(null)
    try {
      setReport(await api.validateDataset(dataset, file))
    } catch (e) {
      setError(e.message || 'Validation failed')
    } finally {
      setBusy('')
    }
  }

  const commit = async () => {
    if (mode === 'replace' && !window.confirm('Replace the whole dataset with this file? The current file is backed up first and can be restored.')) return
    setBusy('commit'); setError('')
    try {
      const res = await api.commitDataset(report.upload_id, mode, skipInvalid)
      setMessage(`Loaded. ${health.datasets[res.dataset].label} now has ${fmt(res.rows_now)} rows. Every screen is using the new data.`)
      setReport(null); setFile(null)
      refresh()
    } catch (e) {
      setError(e.message || 'Could not load the data')
    } finally {
      setBusy('')
    }
  }

  const restore = async (ds, backup) => {
    if (!window.confirm(`Restore ${health.datasets[ds].label} to the version from ${backupLabel(backup)}?`)) return
    setBusy('restore'); setError('')
    try {
      await api.restoreDataset(ds, backup)
      setMessage(`Restored ${health.datasets[ds].label} to ${backupLabel(backup)}.`)
      refresh()
    } catch (e) {
      setError(e.message || 'Restore failed')
    } finally {
      setBusy('')
    }
  }

  const cov = health?.datasets?.deliveries?.coverage

  return (
    <div>
      <PageHeader
        title="Data Manager"
        subtitle="Load new department data safely: every file is checked before use, the old file is backed up, and all screens update at once"
        tag="DATA"
      />
      {error && <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13 }}>{error}</div>}
      {message && <div role="status" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#F0FDF4', border: '1px solid #BBF7D0', color: '#166534', fontSize: 13 }}><CheckCircle size={14} style={{ verticalAlign: -2, marginRight: 6 }} />{message}</div>}

      {cov && (
        <div style={{ padding: '12px 16px', borderRadius: 10, background: '#EFF6FF', border: '1px solid #BFDBFE', fontSize: 13, color: '#1E3A8A', marginBottom: 16 }}>
          <strong>Delivery records now cover:</strong> {cov.label} ({fmt(cov.deliveries)} deliveries{cov.first_dispatch ? `, dispatched ${cov.first_dispatch} to ${cov.last_dispatch}` : ''})
        </div>
      )}

      {/* Dataset status */}
      {health && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: 14, marginBottom: 20 }}>
          {Object.entries(health.datasets).map(([id, d]) => (
            <div key={id} className="card"><div className="card-body">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, color: '#0F172A' }}><Database size={15} color="#F5A800" />{d.label}</div>
              <div style={{ fontSize: 11, color: '#94A3B8', marginTop: 2 }}>{d.file}</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 8 }}>{fmt(d.rows)} <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>rows</span></div>
              <div style={{ fontSize: 12, color: '#475569' }}>
                {d.awcs != null && <>{fmt(d.awcs)} AWCs{d.awcs_not_in_master ? <span style={{ color: '#B45309' }}> · {d.awcs_not_in_master} not in master</span> : ''}<br /></>}
                Updated {when(d.updated_at)}
              </div>
              {d.backups?.length > 0 && (
                <div style={{ marginTop: 8, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <RotateCcw size={12} color="#64748B" />
                  <select aria-label={`Backups for ${d.label}`} defaultValue="" disabled={!!busy}
                    onChange={e => { if (e.target.value) restore(id, e.target.value); e.target.value = '' }}
                    style={{ fontSize: 12, padding: '4px 6px', borderRadius: 6, border: '1px solid #CBD5E1' }}>
                    <option value="">Restore a backup…</option>
                    {d.backups.map(b => <option key={b} value={b}>{backupLabel(b)}</option>)}
                  </select>
                </div>
              )}
            </div></div>
          ))}
        </div>
      )}

      {/* Upload */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><div>
          <div className="card-title"><Upload size={16} style={{ marginRight: 6, verticalAlign: -2, color: '#F5A800' }} />Load a new file</div>
          <div className="card-subtitle">CSV or Excel. Column names and date formats are matched automatically.</div>
        </div></div>
        <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Dataset
              <select value={dataset} onChange={e => { setDataset(e.target.value); setReport(null) }}
                style={{ display: 'block', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13, minWidth: 260 }}>
                {datasets.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>File
              <input type="file" accept=".csv,.xlsx,.xls" onChange={e => { setFile(e.target.files?.[0] || null); setReport(null) }}
                style={{ display: 'block', marginTop: 4, fontSize: 13 }} />
            </label>
            <button className="btn btn-primary" disabled={!file || !!busy} onClick={validate} style={{ padding: '8px 14px', fontSize: 13 }}>
              {busy === 'validate' ? 'Checking…' : 'Check file'}
            </button>
            <a className="btn btn-outline" href={api.dataTemplateUrl(dataset)} style={{ padding: '8px 12px', fontSize: 12, textDecoration: 'none' }}>
              <FileDown size={13} style={{ marginRight: 6 }} /> Template
            </a>
          </div>
          {spec && (
            <div style={{ fontSize: 12, color: '#475569' }}>
              <strong>Required:</strong> {spec.required_columns.join(', ')}
              {spec.optional_columns.length > 0 && <><br /><strong>Optional:</strong> {spec.optional_columns.join(', ')}</>}
            </div>
          )}

          {report && (
            <div style={{ borderTop: '1px solid #E2E8F0', paddingTop: 12 }}>
              <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
                <span><strong>{fmt(report.rows)}</strong> rows in {report.filename}</span>
                <span style={{ color: '#166534' }}><CheckCircle size={13} style={{ verticalAlign: -2 }} /> {fmt(report.valid_rows)} valid</span>
                <span style={{ color: '#991B1B' }}><XCircle size={13} style={{ verticalAlign: -2 }} /> {fmt(report.error_count)} errors</span>
                <span style={{ color: '#92400E' }}><AlertTriangle size={13} style={{ verticalAlign: -2 }} /> {fmt(report.warning_count)} warnings</span>
              </div>
              {report.missing_required_columns.length > 0 && (
                <div style={{ marginTop: 10, padding: 10, borderRadius: 8, background: '#FEF2F2', color: '#991B1B', fontSize: 13 }}>
                  Missing required columns: <strong>{report.missing_required_columns.join(', ')}</strong>. Download the template to see the expected layout.
                </div>
              )}
              {Object.keys(report.column_mapping).length > 0 && (
                <div style={{ marginTop: 8, fontSize: 12, color: '#475569' }}>
                  Columns matched: {Object.entries(report.column_mapping).map(([a, b]) => `${a} → ${b}`).join(' · ')}
                </div>
              )}
              {report.ignored_columns.length > 0 && <div style={{ fontSize: 12, color: '#94A3B8' }}>Ignored: {report.ignored_columns.join(', ')}</div>}
              <IssueTable title={`Errors (${report.error_count})`} items={report.errors} tone="error" />
              <IssueTable title={`Warnings (${report.warning_count})`} items={report.warnings} tone="warning" />

              {report.preview.length > 0 && (
                <div style={{ overflowX: 'auto', marginTop: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Preview (as it will be stored)</div>
                  <table className="data-table">
                    <thead><tr>{Object.keys(report.preview[0]).map(k => <th key={k}>{k}</th>)}</tr></thead>
                    <tbody>{report.preview.map((r, i) => <tr key={i}>{Object.values(r).map((v, j) => <td key={j} style={{ fontSize: 12 }}>{String(v)}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}

              {report.can_commit && (
                <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap', marginTop: 14 }}>
                  {[['append', 'Add to existing data (same AWC + item + month is updated)'], ['replace', 'Replace the whole dataset']].map(([v, l]) => (
                    <label key={v} style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input type="radio" name="mode" checked={mode === v} onChange={() => setMode(v)} /> {l}
                    </label>
                  ))}
                  {report.error_count > 0 && (
                    <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center', color: '#991B1B' }}>
                      <input type="checkbox" checked={skipInvalid} onChange={e => setSkipInvalid(e.target.checked)} /> Skip the {report.bad_rows.length} rows with errors
                    </label>
                  )}
                  <button className="btn btn-primary" disabled={!!busy || (report.error_count > 0 && !skipInvalid)} onClick={commit} style={{ padding: '8px 14px', fontSize: 13 }}>
                    {busy === 'commit' ? 'Loading…' : `Load ${fmt(report.error_count > 0 ? report.valid_rows : report.rows)} rows`}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, fontSize: 12, color: '#475569', padding: '12px 16px', borderRadius: 10, background: '#F8FAFC', border: '1px solid #E2E8F0', marginBottom: 20 }}>
        <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} />
        Anganwadi worker responses (receipt confirmations, location checks) are kept separately and are never overwritten by a data load.
        Each load keeps a backup of the previous file, so any change can be undone from the dataset card above.
      </div>
    </div>
  )
}
