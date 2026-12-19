import { useEffect, useState } from 'react'
import { api } from '../services/api'
import {
  PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer,
  BarChart, Bar, XAxis, YAxis, CartesianGrid
} from 'recharts'
import PageHeader from '../components/PageHeader'

const COLORS = ['#DC2626','#EA580C','#F5A800','#1D4ED8','#16A34A','#8B5CF6']

export default function GrievanceAnalyzer() {
  const [text, setText] = useState('')
  const [district, setDistrict] = useState('')
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(false)
  const [analytics, setAnalytics] = useState(null)
  const [highRisk, setHighRisk] = useState([])

  useEffect(() => {
    Promise.all([api.getGrievanceAnalytics(), api.getHighRiskLocations()]).then(([an, hr]) => {
      setAnalytics(an)
      setHighRisk(hr.slice(0, 10) || [])
    }).catch(() => {})
  }, [])

  const handleAnalyze = async () => {
    setLoading(true)
    setResult(null)
    try {
      const data = await api.analyzeGrievance({ text, district: district || undefined })
      setResult(data)
    } catch {
      setResult({ error: 'Analysis failed.' })
    } finally {
      setLoading(false)
    }
  }

  const categoryData = analytics?.by_category
    ? Object.entries(analytics.by_category).map(([k, v]) => ({ name: k.replace(/_/g, ' '), value: v }))
    : []

  const statusData = analytics?.by_status
    ? Object.entries(analytics.by_status).map(([k, v]) => ({ name: k, value: v }))
    : []

  return (
    <div>
      <PageHeader
        title="Grievance NLP Analyser"
        subtitle="Keyword-based classification, sentiment and priority for grievance redressal; works offline"
        tag="NLP ANALYZER"
      />

      <div className="grid-2" style={{ marginBottom: 20 }}>
        {/* Analyzer */}
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">Analyse Grievance Text</div>
              <div className="card-subtitle">Keyword-based NLP categorisation for offline-first environments</div>
            </div>
          </div>
          <div className="card-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="form-group">
                <label className="form-label">Grievance Text</label>
                <textarea
                  className="form-control"
                  rows={6}
                  placeholder="e.g., No stock available at Anganwadi centre for the past 3 weeks. Children are not receiving rations..."
                  value={text}
                  onChange={e => setText(e.target.value)}
                />
              </div>
              <div className="form-group">
                <label className="form-label">District (Optional)</label>
                <input
                  className="form-control"
                  placeholder="e.g., Visakhapatnam"
                  value={district}
                  onChange={e => setDistrict(e.target.value)}
                />
              </div>
              <button className="btn btn-primary" onClick={handleAnalyze} disabled={loading || !text.trim()}>
                {loading ? <><span className="loading-spinner" /> Analyzing...</> : 'Analyze Grievance'}
              </button>
            </div>
          </div>
        </div>

        {/* Result */}
        {result && !result.error ? (
          <div className={`result-box ${result.is_high_risk ? 'error-box' : 'warning-box'}`}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
              <span style={{ fontWeight: 700, fontSize: 15 }}>{result.grievance_category?.replace(/_/g, ' ')}</span>
              <span className={`badge badge-${result.priority_level?.toLowerCase() === 'critical' ? 'critical' : result.priority_level?.toLowerCase() === 'high' ? 'high' : 'medium'}`}>
                {result.priority_level}
              </span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
              <div>
                <div style={{ fontSize: 10, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Sentiment</div>
                <div style={{ fontWeight: 600, fontSize: 14, marginTop: 2 }}>{result.sentiment}</div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.5px' }}>High Risk</div>
                <div style={{ fontWeight: 600, fontSize: 14, marginTop: 2, color: result.is_high_risk ? '#DC2626' : '#16A34A' }}>
                  {result.is_high_risk ? 'Yes' : 'No'}
                </div>
              </div>
            </div>
            <div className="divider" />
            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6, color: '#374151' }}>Recommended Action:</div>
            <div style={{ fontSize: 13, lineHeight: 1.6, color: '#4B5563' }}>{result.recommended_action}</div>
            {result.escalate_to_poshan_tracker && (
              <div style={{ marginTop: 12, padding: '10px 12px', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: 7, fontSize: 12, fontWeight: 600, color: '#B91C1C' }}>
                ESCALATE TO POSHAN TRACKER IMMEDIATELY
              </div>
            )}
            <div className="divider" />
            <div style={{ fontSize: 11, color: '#6B7280', lineHeight: 1.5 }}>{result.nlp_summary}</div>
          </div>
        ) : result?.error ? (
          <div className="card">
            <div className="card-body">
              <div className="result-box error-box" style={{ fontSize: 13 }}>{result.error}</div>
            </div>
          </div>
        ) : (
          <div className="card">
            <div className="card-body">
              <div className="empty-state">
                <p>Enter grievance text above and click Analyze to classify and prioritize it using NLP.</p>
              </div>
            </div>
          </div>
        )}
      </div>

      {analytics && analytics.available === false && (
        <div className="card" style={{ marginBottom: 20 }}>
          <div className="card-body" style={{ fontSize: 13, color: '#6B7280' }}>
            {analytics.reason} The analyser above works on any grievance text; totals and high-risk locations appear here once records are shared.
          </div>
        </div>
      )}

      {/* Analytics Row */}
      {analytics && analytics.available !== false && (
        <div className="grid-2" style={{ marginBottom: 20 }}>
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">Grievance by Category</div>
                <div className="card-subtitle">{analytics.total_grievances} total grievances analyzed</div>
              </div>
            </div>
            <div className="card-body">
              <ResponsiveContainer width="100%" height={240}>
                <PieChart>
                  <Pie
                    data={categoryData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={90}
                    label={({ name, percent }) => `${name.split(' ').map(w => w[0]).join('')} ${(percent * 100).toFixed(0)}%`}
                    labelLine={false}
                  >
                    {categoryData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Pie>
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">Grievance by Status</div>
                <div className="card-subtitle">Open: {analytics.open_count} | High-Risk: {analytics.high_risk_count}</div>
              </div>
            </div>
            <div className="card-body">
              <ResponsiveContainer width="100%" height={240}>
                <BarChart data={statusData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3F4F6" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                  <Bar dataKey="value" name="Count" radius={[4, 4, 0, 0]}>
                    {statusData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* High Risk Locations */}
      {highRisk.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">High-Risk Locations</div>
              <div className="card-subtitle">Districts and mandals with the most high-risk grievances</div>
            </div>
            <span className="badge badge-critical">{highRisk.reduce((a, b) => a + b.count, 0)} Total</span>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>District</th>
                  <th>Mandal</th>
                  <th>High-Risk Count</th>
                </tr>
              </thead>
              <tbody>
                {highRisk.map((row, i) => (
                  <tr key={i}>
                    <td style={{ fontWeight: 700, color: '#F5A800' }}>#{i + 1}</td>
                    <td style={{ fontWeight: 600 }}>{row.district}</td>
                    <td>{row.mandal}</td>
                    <td><span className="badge badge-critical">{row.count}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Recurring Issues */}
      {analytics?.recurring_issues?.length > 0 && (
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">Recurring Issues</div>
              <div className="card-subtitle">Categories with high complaint frequency requiring systemic intervention</div>
            </div>
          </div>
          <div className="card-body">
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              {analytics.recurring_issues.map(issue => (
                <div key={issue} className="badge badge-high" style={{ fontSize: 12, padding: '6px 12px' }}>
                  {issue.replace(/_/g, ' ')}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Summary Stats */}
      {analytics && (
        <div className="card">
          <div className="card-header"><div className="card-title">Grievance Analytics Summary</div></div>
          <div className="card-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
              {[
                { label: 'Total Grievances', value: analytics.total_grievances },
                { label: 'Open Grievances', value: analytics.open_count },
                { label: 'High-Risk Grievances', value: analytics.high_risk_count },
                { label: 'Avg Resolution Time', value: analytics.avg_resolution_days == null ? '—' : `${analytics.avg_resolution_days} days` },
              ].map(({ label, value }) => (
                <div key={label} style={{ padding: '12px 14px', background: '#F9FAFB', borderRadius: 8, textAlign: 'center' }}>
                  <div style={{ fontSize: 10, color: '#6B7280', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{label}</div>
                  <div style={{ fontWeight: 700, fontSize: 18, marginTop: 4 }}>{value}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
