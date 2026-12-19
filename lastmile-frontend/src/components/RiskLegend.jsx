import { RISK_RAMP, RISK_LABELS } from '../constants/chartColors'

// Legend for charts coloured by the warm risk ramp.
export default function RiskLegend({ levels = ['low', 'medium', 'high', 'critical'], labels = RISK_LABELS }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 11, color: '#475569', marginTop: 6 }}>
      {levels.map(l => (
        <span key={l} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: RISK_RAMP[l] }} />{labels[l]}
        </span>
      ))}
    </div>
  )
}
