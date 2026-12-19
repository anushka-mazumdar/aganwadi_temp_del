import { Database } from 'lucide-react'
import { Link } from 'react-router-dom'

// Shown on screens whose data the department has not shared yet.
export default function NoDepartmentData({ reason, needs, compact = false }) {
  // The server's reason starts with the same words as the heading: show the rest only.
  const rest = (reason || '').replace(/^No department data yet:\s*/i, '')
  const text = rest ? rest[0].toUpperCase() + rest.slice(1) : 'The department has not shared the data this screen needs.'
  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div className="card-body" style={{ display: 'flex', gap: 14, alignItems: 'flex-start', padding: compact ? 14 : 24 }}>
        <Database size={compact ? 18 : 26} style={{ color: '#0284C7', flexShrink: 0, marginTop: 2 }} />
        <div style={{ fontSize: 13, color: '#334155', lineHeight: 1.6 }}>
          <div style={{ fontWeight: 800, fontSize: compact ? 14 : 16, color: '#0F172A' }}>No department data yet</div>
          <div>{text}</div>
          {needs && <div style={{ marginTop: 6, color: '#64748B' }}>Needed: {needs}</div>}
          {!compact && (
            <div style={{ marginTop: 6, color: '#64748B' }}>
              Every other screen runs on the department's AWC master, supplier vehicle file and BS Kit and egg inventory logs.
              When the data is shared it can be added in the <Link to="/data">Data Manager</Link>.
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
