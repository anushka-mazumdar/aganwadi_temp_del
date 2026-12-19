import { useEffect, useState } from 'react'
import { ZapOff, Lock, Droplets, AlertTriangle, Download, Info } from 'lucide-react'
import { api } from '../services/api'
import NoDepartmentData from '../components/NoDepartmentData'
import PageHeader from '../components/PageHeader'

const fmt = (n) => (n == null ? '--' : Math.round(n).toLocaleString('en-IN'))
const GAP_META = {
  no_electricity: { label: 'No electricity', short: 'Power', icon: ZapOff, color: '#64748B' },
  insecure_storage: { label: 'Insecure storage', short: 'Storage', icon: Lock, color: '#B45309' },
  no_drinking_water: { label: 'No drinking water', short: 'Water', icon: Droplets, color: '#0284C7' },
}
const PLAN_COLOR = { STANDARD: '#16A34A', SHORT_CYCLE: '#F59E0B', SMALL_PERISHABLE_LOTS: '#0284C7', WEEKLY_ALL: '#DC2626' }

function GapChips({ gaps }) {
  return (
    <span style={{ display: 'inline-flex', gap: 4, flexWrap: 'wrap' }}>
      {gaps.map(g => {
        const M = GAP_META[g]
        return (
          <span key={g} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700, padding: '2px 6px', borderRadius: 6, background: '#F1F5F9', color: M.color }}>
            <M.icon size={10} /> {M.short}
          </span>
        )
      })}
    </span>
  )
}

function Pct({ value, color }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ width: 60, height: 6, background: '#E2E8F0', borderRadius: 3 }}>
        <div style={{ width: `${Math.min(value, 100)}%`, height: '100%', background: color, borderRadius: 3 }} />
      </div>
      <span style={{ fontSize: 12 }}>{value}%</span>
    </div>
  )
}

function downloadCsv(rows, gapLabel) {
  const header = ['Rank', 'AWC ID', 'AWC name', 'District', 'Project', 'Block', 'Children', 'Women', 'Other gaps']
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines = [header, ...rows.map(r => [r.rank, r.awc_id, r.awc_name, r.district, r.project, r.block, r.children, r.women, r.other_gaps.map(g => GAP_META[g].label).join('; ')])]
  const blob = new Blob([lines.map(l => l.map(esc).join(',')).join('\n')], { type: 'text/csv' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `awc-funding-priority-${gapLabel.toLowerCase().replace(/[^a-z]+/g, '-')}.csv`
  a.click()
  URL.revokeObjectURL(a.href)
}

export default function StorageFit() {
  const [summary, setSummary] = useState(null)
  const [gap, setGap] = useState('no_electricity')
  const [district, setDistrict] = useState('')
  const [priority, setPriority] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    api.getStorageFitSummary()
      .then(setSummary)
      .catch(e => setError(e.message || 'Could not load storage data'))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    api.getFundingPriority({ gap, ...(district ? { district } : {}), limit: 100 })
      .then(setPriority)
      .catch(e => setError(e.message || 'Could not load priority list'))
  }, [gap, district])

  if (loading) {
    return (
      <div className="empty-state">
        <div className="loading-spinner" style={{ width: 32, height: 32, margin: '0 auto' }} />
        <p style={{ marginTop: 16 }}>Checking infrastructure at every centre...</p>
      </div>
    )
  }

  if (summary?.available === false) {
    return (
      <div>
        <PageHeader
          title="Storage Fit"
          subtitle="Deliver what each centre can safely store, and know which centres to fix first"
          tag="INFRASTRUCTURE"
        />
        <NoDepartmentData reason={summary.reason}
          needs="an infrastructure survey per AWC: electricity, drinking water, building type, compound wall" />
      </div>
    )
  }

  const t = summary?.totals

  return (
    <div>
      <PageHeader
        title="Storage Fit"
        subtitle="Deliver what each centre can safely store, and know which centres to fix first"
        tag="INFRASTRUCTURE"
      />
      {error && <div role="alert" style={{ marginBottom: 16, padding: '12px 16px', borderRadius: 10, background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', fontSize: 13 }}>{error}</div>}

      {t && (
        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))' }}>
          <div className="kpi-card critical"><div className="kpi-label">No Electricity</div><div className="kpi-value">{fmt(t.no_electricity)}</div>
            <div className="kpi-sub">{fmt(t.children_at_awcs_without_electricity)} children; milk & eggs cannot be kept cool</div><div className="kpi-icon critical"><ZapOff size={18} /></div></div>
          <div className="kpi-card warning"><div className="kpi-label">Insecure Storage</div><div className="kpi-value">{fmt(t.insecure_storage)}</div>
            <div className="kpi-sub">Rented, no compound wall</div><div className="kpi-icon warning"><Lock size={18} /></div></div>
          <div className="kpi-card info"><div className="kpi-label">No Drinking Water</div><div className="kpi-value">{fmt(t.no_drinking_water)}</div>
            <div className="kpi-sub">Hot cooked meal hygiene risk</div><div className="kpi-icon info"><Droplets size={18} /></div></div>
          <div className="kpi-card yellow"><div className="kpi-label">All Three Gaps</div><div className="kpi-value">{fmt(t.all_three_gaps)}</div>
            <div className="kpi-sub">{fmt(t.no_gaps)} centres have none</div><div className="kpi-icon yellow"><AlertTriangle size={18} /></div></div>
        </div>
      )}

      {/* Delivery plans */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><div>
          <div className="card-title">How to deliver to each centre</div>
          <div className="card-subtitle">Delivery schedule matched to what the centre can store safely</div>
        </div></div>
        <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {summary.delivery_plans.map(p => (
            <div key={p.plan} style={{ borderRadius: 10, border: '1px solid #E2E8F0', borderTop: `4px solid ${PLAN_COLOR[p.plan]}`, padding: 12 }}>
              <div style={{ fontWeight: 700, color: '#0F172A' }}>{p.label}</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{fmt(p.awcs)} <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>AWCs</span></div>
              <div style={{ fontSize: 12, color: '#64748B' }}>{fmt(p.children)} children</div>
              <div style={{ fontSize: 12, marginTop: 8 }}><strong>Milk & eggs:</strong> {p.perishables}</div>
              <div style={{ fontSize: 12 }}><strong>Dry rations:</strong> {p.dry_rations}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Funding priority */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div className="card-title">Fix these first</div>
            <div className="card-subtitle">Centres with the gap, ranked by children who would benefit. Use the list to back a funding request.</div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Gap
              <select value={gap} onChange={e => setGap(e.target.value)} style={{ display: 'block', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}>
                {Object.entries(GAP_META).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
              </select>
            </label>
            <label style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>District
              <select value={district} onChange={e => setDistrict(e.target.value)} style={{ display: 'block', marginTop: 4, padding: '7px 10px', borderRadius: 8, border: '1px solid #CBD5E1', fontSize: 13 }}>
                <option value="">All districts</option>
                {[...(summary?.by_district || [])].sort((a, b) => a.district.localeCompare(b.district)).map(d => <option key={d.district} value={d.district}>{d.district}</option>)}
              </select>
            </label>
            <button className="btn btn-outline" disabled={!priority?.awcs?.length} onClick={() => downloadCsv(priority.awcs, priority.gap_label.split(':')[0])} style={{ padding: '8px 12px', fontSize: 12 }}>
              <Download size={13} style={{ marginRight: 6 }} /> Download CSV
            </button>
          </div>
        </div>
        {priority && (
          <>
            <div style={{ padding: '10px 16px', fontSize: 13, color: '#334155' }}>
              <strong>{fmt(priority.awcs_with_gap)}</strong> centres{district ? ` in ${district}` : ''} have this gap, serving <strong>{fmt(priority.children_at_these_awcs)}</strong> children.
              Fixing the top {priority.awcs.length} would reach <strong>{fmt(priority.top_children_covered)}</strong> children.
            </div>
            <div style={{ overflowX: 'auto', maxHeight: 440, overflowY: 'auto' }}>
              <table className="data-table">
                <thead><tr><th>#</th><th>AWC</th><th>District</th><th>Project</th><th>Children</th><th>Women</th><th>Other gaps</th></tr></thead>
                <tbody>
                  {priority.awcs.map(a => (
                    <tr key={a.awc_id}>
                      <td>{a.rank}</td>
                      <td style={{ fontWeight: 600 }}>{a.awc_name}<div style={{ fontSize: 11, color: '#94A3B8', fontWeight: 400 }}>{a.awc_id} · {a.block}</div></td>
                      <td>{a.district}</td>
                      <td>{a.project}</td>
                      <td style={{ fontWeight: 700 }}>{a.children}</td>
                      <td>{a.women}</td>
                      <td>{a.other_gaps.length ? <GapChips gaps={a.other_gaps} /> : <span style={{ color: '#94A3B8' }}>None</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* District table */}
      <div className="card" style={{ marginBottom: 20 }}>
        <div className="card-header"><div>
          <div className="card-title">Gaps by district</div>
          <div className="card-subtitle">Share of centres with each gap, worst electricity coverage first</div>
        </div></div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table">
            <thead><tr><th>District</th><th>AWCs</th><th>No electricity</th><th>Insecure storage</th><th>No drinking water</th><th>All three</th><th>Children at centres with a gap</th></tr></thead>
            <tbody>
              {summary.by_district.map(d => (
                <tr key={d.district}>
                  <td style={{ fontWeight: 600 }}>{d.district}</td>
                  <td>{fmt(d.awcs)}</td>
                  <td><Pct value={d.no_electricity_pct} color={GAP_META.no_electricity.color} /></td>
                  <td><Pct value={d.insecure_storage_pct} color={GAP_META.insecure_storage.color} /></td>
                  <td><Pct value={d.no_drinking_water_pct} color={GAP_META.no_drinking_water.color} /></td>
                  <td>{fmt(d.all_three_gaps)}</td>
                  <td>{fmt(d.children_at_gap_awcs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, fontSize: 12, color: '#92400E', padding: '12px 16px', borderRadius: 10, background: '#FFFBEB', border: '1px solid #FDE68A', marginBottom: 20 }}>
        <Info size={14} style={{ flexShrink: 0, marginTop: 1 }} /> Source: {summary.source}. {summary.caveat}
      </div>
    </div>
  )
}
