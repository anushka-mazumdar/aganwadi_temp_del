// Chart colours for ordered risk levels: one warm hue, light (low) to dark (critical).
// Validated as an ordinal ramp on the white card surface (monotone lightness,
// visible steps, lightest step >= 2:1 contrast). Status colours (red/green badges)
// stay separate and are only used with an icon or label.
export const RISK_RAMP = {
  low: '#E09A3E',
  medium: '#C77B2B',
  high: '#9E571B',
  critical: '#6A3511',
}

export const RISK_LABELS = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }

// Single-series bars that are not a risk scale
export const SERIES_COLOR = '#C77B2B'
