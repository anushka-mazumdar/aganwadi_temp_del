import React from 'react'
import { Info } from 'lucide-react'
import { DEMO_MODE } from '../config/demo'

export default function PageHeader({
  title,
  subtitle,
  tag,
  notice,
  extraBadges = [],
  actionButton,
  extraContent,
}) {
  return (
    <div className="page-hero-banner">
      <div className="hero-banner-header">
        <div className="hero-badge-group">
          {tag && (
            <span className="hero-badge hero-badge-tag">{tag}</span>
          )}
          {extraBadges.map((b, i) => (
            <span key={i} className="hero-badge hero-badge-tag">{b}</span>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {actionButton}
          <div className="hero-status-group">
            <div className="status-pill">
              <div className="status-dot" />
              API Connected
            </div>
          </div>
        </div>
      </div>

      <h1 className="hero-title">{title}</h1>
      {subtitle && <p className="hero-subtitle">{subtitle}</p>}

      {extraContent}

      {notice && (
        <div className="hero-notice">
          <Info size={15} style={{ flexShrink: 0 }} />
          <span>{notice}</span>
        </div>
      )}
    </div>
  )
}
