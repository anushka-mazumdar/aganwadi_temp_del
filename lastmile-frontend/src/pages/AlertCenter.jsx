import React, { useEffect, useState, useCallback } from 'react'
import { api } from '../services/api'
import { DEMO_MODE } from '../config/demo'
import HierarchySelector from '../components/HierarchySelector'
import PageHeader from '../components/PageHeader'
import {
  AlertTriangle, AlertCircle, CheckCircle, Clock, Package, Truck,
  Users, Filter, RefreshCw, X, ChevronRight, ShieldAlert, ArrowRight, UserCheck, Layers, FileText, TrendingUp
} from 'lucide-react'
import { TRACKED_COMMODITIES } from '../constants/commodities'

const MAX_SHOWN = 300 // rows drawn at once

const ALERT_TYPES = [
  { key: 'COMPOUND_DELAY_STOCKOUT', label: 'Delay + Stockout' },
  { key: 'STOCKOUT', label: 'Stockout Risk' },
  { key: 'DELIVERY_DELAY', label: 'Delivery Delay' },
  { key: 'PREDICTED_DELAY', label: 'Predicted Delay (AI)' },
  { key: 'SHORT_DELIVERY', label: 'Short Delivery' },
  { key: 'BENEFICIARY_INTERRUPTION', label: 'Beneficiary Interruption' },
]

const SEVERITY_BADGE = {
  Critical: { bg: '#FEF2F2', text: '#DC2626', border: '#FCA5A5', icon: ShieldAlert },
  High: { bg: '#FFF7ED', text: '#EA580C', border: '#FFEDD5', icon: AlertTriangle },
  Medium: { bg: '#FEF3C7', text: '#D97706', border: '#FDE68A', icon: AlertCircle },
  Low: { bg: '#F3F4F6', text: '#4B5563', border: '#E5E7EB', icon: Clock }
}

function KpiCard({ title, value, sub, icon: Icon, color, bg }) {
  return (
    <div style={{
      background: '#FFFFFF',
      borderRadius: 12,
      padding: '16px 20px',
      border: '1px solid #E5E7EB',
      boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
      display: 'flex',
      alignItems: 'center',
      gap: 16
    }}>
      <div style={{
        width: 44,
        height: 44,
        borderRadius: 10,
        background: bg || '#F3F4F6',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: color || '#374151',
        flexShrink: 0
      }}>
        <Icon size={22} />
      </div>
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.5 }}>
          {title}
        </div>
        <div style={{ fontSize: 22, fontWeight: 800, color: '#111827', marginTop: 2 }}>
          {typeof value === 'number' ? value.toLocaleString('en-IN') : value}
        </div>
        {sub && <div style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>{sub}</div>}
      </div>
    </div>
  )
}

export default function AlertCenter() {
  // Real Delivery Alerts state
  const [realDeliveryAlerts, setRealDeliveryAlerts] = useState([])
  const [realAlertsLoading, setRealAlertsLoading] = useState(true)

  const fetchRealAlerts = useCallback(() => {
    setRealAlertsLoading(true)
    api.getRealBskitAnomalies()
      .then(res => {
        const rows = (res.data || []).filter(r =>
          ['UNCONFIRMED', 'RECEIPT_ZERO_QTY', 'SHORT_RECEIPT'].includes(r.delivery_status) || r.transit_delay_flag === 1
        )
        setRealDeliveryAlerts(rows)
      })
      .catch(err => console.error('Failed to load delivery anomalies:', err))
      .finally(() => setRealAlertsLoading(false))
  }, [])

  useEffect(() => {
    fetchRealAlerts()
  }, [fetchRealAlerts])

  // Filters
  const [hierarchy, setHierarchy] = useState({ state: 'Andhra Pradesh', district: '', icds_project: '', sector: '', anganwadi_id: '' })
  const [commodity, setCommodity] = useState('')
  const [alertType, setAlertType] = useState('')
  const [severity, setSeverity] = useState('')
  const [status, setStatus] = useState('')

  // State
  const [alerts, setAlerts] = useState([])
  const [alertTotal, setAlertTotal] = useState(0)
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Modal Detail state
  const [selectedAlert, setSelectedAlert] = useState(null)
  const [alertDetail, setAlertDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)

  // Build params safely (ignore empty strings)
  const buildParams = useCallback(() => {
    const p = {}
    if (hierarchy.district) p.district = hierarchy.district
    if (hierarchy.icds_project) p.icds_project = hierarchy.icds_project
    if (hierarchy.sector) p.sector = hierarchy.sector
    if (hierarchy.anganwadi_id) p.anganwadi_id = hierarchy.anganwadi_id
    if (commodity) p.commodity = commodity
    if (alertType) p.alert_type = alertType
    if (severity) p.severity = severity
    if (status) p.status = status
    return p
  }, [hierarchy, commodity, alertType, severity, status])

  // Fetch alerts and summary
  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    setAlerts([])
    setSummary(null)

    const params = buildParams()
    try {
      const [listRes, summaryRes] = await Promise.all([
        api.getIcdsAlerts(params),
        api.getIcdsAlertsSummary(params)
      ])
      setAlerts(listRes?.alerts || [])
      setAlertTotal(listRes?.total || 0)
      setSummary(summaryRes || null)
    } catch (err) {
      console.error('Failed to fetch ICDS alerts:', err)
      setError('Unable to load ICDS alerts. Please check backend status and retry.')
    } finally {
      setLoading(false)
    }
  }, [buildParams])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Reset filters
  const handleResetFilters = () => {
    setHierarchy({ state: 'Andhra Pradesh', district: '', icds_project: '', sector: '', anganwadi_id: '' })
    setCommodity('')
    setAlertType('')
    setSeverity('')
    setStatus('')
  }

  // Open detail view for alert
  const handleViewDetail = async (alertObj) => {
    setSelectedAlert(alertObj)
    setAlertDetail(null)
    setDetailLoading(true)
    try {
      const fullDetail = await api.getIcdsAlertDetail(alertObj.alert_id)
      setAlertDetail(fullDetail)
    } catch (err) {
      console.error('Failed to load alert detail:', err)
      setAlertDetail(alertObj) // fallback to item
    } finally {
      setDetailLoading(false)
    }
  }

  const isFiltered = !!(
    hierarchy.district || hierarchy.icds_project || hierarchy.sector || hierarchy.anganwadi_id ||
    commodity || alertType || severity || status
  )

  const getAlertLabel = (typeKey) => {
    const found = ALERT_TYPES.find(t => t.key === typeKey)
    return found ? found.label : typeKey.replace(/_/g, ' ')
  }

  return (
    <div style={{ paddingBottom: 40 }}>
      <PageHeader
        title="ICDS Alert Center"
        subtitle={DEMO_MODE ? "Delivery delay, zero-receipt, and short-receipt anomaly alerts across Anganwadi Centers." : "Automatic alerts for delays, predicted delays, stock-outs, short deliveries and stock not reaching beneficiaries, sent to the right level of the ICDS hierarchy."}
        tag="ALERTS & AI"
        actionButton={
          <button
            onClick={() => { fetchRealAlerts(); if (!DEMO_MODE) fetchData(); }}
            disabled={DEMO_MODE ? realAlertsLoading : (loading || realAlertsLoading)}
            className="btn btn-outline"
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 13, background: '#FFFFFF' }}
          >
            <RefreshCw size={14} className={(DEMO_MODE ? realAlertsLoading : loading) ? 'spin' : ''} />
            Refresh Alerts
          </button>
        }
      />

      {/* ────────────────────────────────────────────────────────── */}
      {/* Real Delivery Alerts Panel (WD&CW BS Kit Data)             */}
      {/* ────────────────────────────────────────────────────────── */}
      <div className="card" style={{
        marginBottom: 20,
        border: '2px solid #DC2626',
        borderRadius: 12,
        background: '#FFFFFF',
        padding: 18,
        boxShadow: '0 4px 6px -1px rgba(220, 38, 38, 0.08)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={20} color="#DC2626" />
              <h2 style={{ fontSize: 17, fontWeight: 800, color: '#991B1B', margin: 0 }}>
                Delivery Alerts
              </h2>
              <span style={{ background: '#FEE2E2', color: '#991B1B', fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 6 }}>
                AP WD&amp;CW
              </span>
            </div>
            <p style={{ margin: '4px 0 0', color: '#64748B', fontSize: 12 }}>
              Flagged anomalies: Unconfirmed in-transit dispatches, zero-quantity receipts, and short delivery receipts
            </p>
          </div>
          <span style={{ background: '#DC2626', color: '#fff', fontSize: 11, fontWeight: 800, padding: '4px 10px', borderRadius: 9999 }}>
            {realDeliveryAlerts.length} Flagged Anomalies{realDeliveryAlerts.length > MAX_SHOWN ? ` (showing the first ${MAX_SHOWN})` : ''}
          </span>
        </div>

        {realAlertsLoading ? (
          <div style={{ padding: 16, textAlign: 'center', color: '#64748B' }}>
            <div className="loading-spinner" style={{ width: 18, height: 18, margin: '0 auto 6px' }} />
            Loading delivery alerts...
          </div>
        ) : realDeliveryAlerts.length === 0 ? (
          <div style={{ padding: 14, color: '#16A34A', textAlign: 'center', fontSize: 13 }}>
            ✓ No delivery anomalies detected.
          </div>
        ) : (
          <div style={{ overflowX: 'auto', maxHeight: 240 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>AWC ID</th>
                  <th>Center / Sector</th>
                  <th>Anomaly Type</th>
                  <th>Dispatched</th>
                  <th>Received</th>
                  <th>Dispatch Date</th>
                  <th>Receipt Date</th>
                  <th>Supplier</th>
                  <th>Transit Duration</th>
                </tr>
              </thead>
              <tbody>
                {realDeliveryAlerts.slice(0, MAX_SHOWN).map((a, i) => {
                  const st = a.delivery_status || (a.transit_delay_flag ? 'UNCONFIRMED' : 'ANOMALY')
                  const isZero = st === 'RECEIPT_ZERO_QTY'
                  const isShort = st === 'SHORT_RECEIPT'
                  const badgeColor = isZero ? '#991B1B' : isShort ? '#EA580C' : '#1D4ED8'
                  const badgeBg = isZero ? '#FEE2E2' : isShort ? '#FFEDD5' : '#DBEAFE'

                  return (
                    <tr key={i}>
                      <td style={{ fontFamily: 'monospace', fontWeight: 700, fontSize: 12, color: '#0369A1' }}>
                        {a.AWCID}
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{a.AWCName || `AWC ${a.AWCID}`}</div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>{a.Sector} ({a.District})</div>
                      </td>
                      <td>
                        <span style={{
                          fontSize: 10,
                          fontWeight: 800,
                          padding: '3px 8px',
                          borderRadius: 6,
                          background: badgeBg,
                          color: badgeColor
                        }}>
                          {st === 'RECEIPT_ZERO_QTY' ? 'ZERO QTY RECEIVED' : st}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700 }}>{a.DispatchQty}</td>
                      <td style={{ textAlign: 'right', fontWeight: 700, color: isZero ? '#DC2626' : 'inherit' }}>
                        {a.ReceivedQty ?? '—'}
                      </td>
                      <td style={{ fontSize: 11, color: '#64748B' }}>
                        {a.dispatch_dt ? new Date(a.dispatch_dt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—'}
                      </td>
                      <td style={{ fontSize: 11, color: '#64748B' }}>
                        {a.receipt_dt ? new Date(a.receipt_dt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Unacknowledged'}
                      </td>
                      <td style={{ fontSize: 11, color: '#475569' }}>
                        {a.SupplierName || a.SupplierID}
                      </td>
                      <td style={{ fontSize: 11, color: '#64748B' }}>
                        {a.transit_duration_days != null ? `${a.transit_duration_days} days` : 'Overdue'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 5-Level Hierarchy Selector Component */}
      <HierarchySelector value={hierarchy} onChange={setHierarchy} />

      {/* Additional Attribute Filters */}
      <div style={{
        background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 10,
        padding: '12px 16px', marginBottom: 20, display: 'flex', alignItems: 'center',
        gap: 12, flexWrap: 'wrap', boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#374151' }}>
          <Filter size={15} color="#4B5563" /> Attribute Filters:
        </div>

        {/* Commodity Filter */}
        <select
          value={commodity}
          onChange={e => setCommodity(e.target.value)}
          className="form-select"
          style={{ minWidth: 160, fontSize: 12 }}
        >
          <option value="">Eggs and BS kits</option>
          {TRACKED_COMMODITIES.map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        {/* Alert Type Filter */}
        <select
          value={alertType}
          onChange={e => setAlertType(e.target.value)}
          className="form-select"
          style={{ minWidth: 180, fontSize: 12 }}
        >
          <option value="">All Alert Types</option>
          {ALERT_TYPES.map(t => (
            <option key={t.key} value={t.key}>{t.label}</option>
          ))}
        </select>

        {/* Severity Filter */}
        <select
          value={severity}
          onChange={e => setSeverity(e.target.value)}
          className="form-select"
          style={{ minWidth: 140, fontSize: 12 }}
        >
          <option value="">All Severities</option>
          <option value="Critical">Critical</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
        </select>

        {/* Status Filter */}
        <select
          value={status}
          onChange={e => setStatus(e.target.value)}
          className="form-select"
          style={{ minWidth: 130, fontSize: 12 }}
        >
          <option value="">All Statuses</option>
          <option value="Active">Active</option>
        </select>

        {isFiltered && (
          <button
            onClick={handleResetFilters}
            className="btn btn-outline"
            style={{ padding: '6px 12px', fontSize: 12, color: '#DC2626', borderColor: '#FCA5A5', marginLeft: 'auto' }}
          >
            Clear All Filters
          </button>
        )}
      </div>

      {/* Loading Skeleton / Spinner */}
      {loading && (
        <div style={{
          background: '#FFFFFF', borderRadius: 12, border: '1px solid #E5E7EB',
          padding: 40, textAlign: 'center', marginBottom: 20
        }}>
          <RefreshCw size={28} className="spin" color="#1D4ED8" style={{ marginBottom: 12 }} />
          <div style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>Loading ICDS Alerts...</div>
          <div style={{ fontSize: 13, color: '#6B7280', marginTop: 4 }}>
            Evaluating shipment delay risks, stock balances, demand forecasts, and beneficiary impacts for selected scope.
          </div>
        </div>
      )}

      {/* Error Alert State */}
      {!loading && error && (
        <div style={{
          background: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: 12,
          padding: 20, marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AlertTriangle size={24} color="#DC2626" />
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#991B1B' }}>Unable to load ICDS alerts.</div>
              <div style={{ fontSize: 12, color: '#B91C1C', marginTop: 2 }}>{error}</div>
            </div>
          </div>
          <button
            onClick={fetchData}
            className="btn btn-primary"
            style={{ padding: '8px 16px', fontSize: 13, background: '#DC2626' }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Dynamic Summary KPI Cards */}
      {!loading && !error && summary && (
        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 16,
          marginBottom: 24
        }}>
          <KpiCard
            title="Total Alerts"
            value={summary.total_alerts}
            sub="Active operational alerts"
            icon={ShieldAlert}
            color="#1D4ED8"
            bg="#DBEAFE"
          />
          <KpiCard
            title="Critical Alerts"
            value={summary.critical_alerts}
            sub="Requires immediate action"
            icon={AlertTriangle}
            color="#DC2626"
            bg="#FEF2F2"
          />
          <KpiCard
            title="High Risk Alerts"
            value={summary.high_alerts}
            sub="High priority monitoring"
            icon={AlertCircle}
            color="#EA580C"
            bg="#FFF7ED"
          />
          <KpiCard
            title="Forecast Stockouts"
            value={summary.demand_forecast_stockout_alerts ?? summary.forecast_stockout_alerts ?? 0}
            sub="Proactive AI forecast alerts"
            icon={TrendingUp}
            color="#0284C7"
            bg="#E0F2FE"
          />
          <KpiCard
            title="Compound Alerts"
            value={summary.compound_alerts}
            sub="Delay + Stockout risk"
            icon={Layers}
            color="#7C3AED"
            bg="#F3E8FF"
          />
          <KpiCard
            title="Stockout Alerts"
            value={summary.stockout_alerts}
            sub="Stock < 7 days remaining"
            icon={Package}
            color="#D97706"
            bg="#FEF3C7"
          />
          <KpiCard
            title="Delivery Delay Alerts"
            value={summary.delivery_delay_alerts}
            sub="Shipments behind schedule"
            icon={Truck}
            color="#0284C7"
            bg="#E0F2FE"
          />
          <KpiCard
            title="Beneficiary Interruption"
            value={summary.beneficiary_interruption_alerts}
            sub="Distribution stalled"
            icon={Users}
            color="#C026D3"
            bg="#FAE8FF"
          />
          <KpiCard
            title="Beneficiaries Affected"
            value={summary.affected_beneficiaries.toLocaleString()}
            sub="Total impacted individuals"
            icon={Users}
            color="#059669"
            bg="#D1FAE5"
          />
        </div>
      )}

      {/* Main Alert Feed or Empty State */}
      {!loading && !error && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldAlert size={18} color="#DC2626" />
              <h3 style={{ fontSize: 16, fontWeight: 700, color: '#111827', margin: 0 }}>
                Active Operational Alerts ({alertTotal > alerts.length ? `most severe ${alerts.length} of ${Number(alertTotal).toLocaleString('en-IN')}` : alerts.length})
              </h3>
            </div>
            {isFiltered && (
              <span style={{ fontSize: 12, color: '#6B7280', fontStyle: 'italic' }}>
                Filtered view active
              </span>
            )}
          </div>

          {alerts.length === 0 ? (
            <div style={{
              background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 12,
              padding: '40px 20px', textAlign: 'center', boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
            }}>
              <CheckCircle size={36} color="#16A34A" style={{ marginBottom: 10 }} />
              <div style={{ fontSize: 16, fontWeight: 700, color: '#111827' }}>
                No active alerts for the selected scope.
              </div>
              <div style={{ fontSize: 13, color: '#6B7280', marginTop: 4, maxWidth: 480, margin: '4px auto 16px' }}>
                Current supply movement and inventory conditions do not have any alerts matching the selected filters.
              </div>
              {isFiltered && (
                <button onClick={handleResetFilters} className="btn btn-outline" style={{ fontSize: 12 }}>
                  Clear Filters
                </button>
              )}
            </div>
          ) : (
            alerts.map((a) => {
              const sevConfig = SEVERITY_BADGE[a.severity] || SEVERITY_BADGE['Medium']
              const IconComp = sevConfig.icon
              const isCompound = a.alert_type === 'COMPOUND_DELAY_STOCKOUT'
              const isForecast = a.alert_type === 'DEMAND_FORECAST_STOCKOUT' || a.is_proactive

              return (
                <div
                  key={a.alert_id}
                  style={{
                    background: '#FFFFFF',
                    borderRadius: 12,
                    border: isForecast ? '2px solid #38BDF8' : (isCompound ? '2px solid #FCA5A5' : `1px solid ${sevConfig.border}`),
                    boxShadow: isForecast ? '0 4px 12px rgba(2, 132, 199, 0.08)' : (isCompound ? '0 4px 12px rgba(220, 38, 38, 0.08)' : '0 1px 3px rgba(0,0,0,0.05)'),
                    padding: 20,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                    position: 'relative',
                    overflow: 'hidden'
                  }}
                >
                  {/* Left severity color bar */}
                  <div style={{
                    position: 'absolute', top: 0, left: 0, bottom: 0, width: 6,
                    background: isForecast ? '#0284C7' : sevConfig.text
                  }} />

                  {/* Top Badge & Hierarchy Header */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, paddingLeft: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{
                        background: sevConfig.bg, color: sevConfig.text, border: `1px solid ${sevConfig.border}`,
                        padding: '3px 10px', borderRadius: 12, fontSize: 11, fontWeight: 800,
                        display: 'inline-flex', alignItems: 'center', gap: 4
                      }}>
                        <IconComp size={12} /> {a.severity.toUpperCase()}
                      </span>

                      {isForecast && (
                        <span style={{
                          background: '#E0F2FE', color: '#0369A1', border: '1px solid #BAE6FD',
                          padding: '3px 10px', borderRadius: 12, fontSize: 11, fontWeight: 800,
                          display: 'inline-flex', alignItems: 'center', gap: 4
                        }}>
                          <TrendingUp size={12} /> PROACTIVE FORECAST
                        </span>
                      )}

                      <span style={{
                        background: isForecast ? '#E0F2FE' : (isCompound ? '#FEE2E2' : '#F3F4F6'),
                        color: isForecast ? '#0369A1' : (isCompound ? '#991B1B' : '#374151'),
                        padding: '3px 10px', borderRadius: 12, fontSize: 11, fontWeight: 700
                      }}>
                        {getAlertLabel(a.alert_type)}
                      </span>

                      {a.commodity && (
                        <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '3px 10px', borderRadius: 12, fontSize: 11, fontWeight: 700 }}>
                          {a.commodity}
                        </span>
                      )}
                    </div>

                    {/* Location Breadcrumb */}
                    <div style={{ fontSize: 12, fontWeight: 600, color: '#4B5563', display: 'flex', alignItems: 'center', gap: 4 }}>
                      <span>{a.district || 'AP'}</span>
                      {a.icds_project && <>&rarr; <span>{a.icds_project}</span></>}
                      {a.sector && <>&rarr; <span>{a.sector}</span></>}
                      {a.anganwadi_name && <>&rarr; <strong style={{ color: '#111827' }}>{a.anganwadi_name}</strong></>}
                    </div>
                  </div>

                  {/* Main Problem Description */}
                  <div style={{ paddingLeft: 6 }}>
                    <div style={{ fontSize: 15, fontWeight: 700, color: '#111827', lineHeight: 1.4 }}>
                      {a.problem}
                    </div>
                  </div>

                  {/* Metrics Strip */}
                  <div style={{
                    paddingLeft: 6, display: 'flex', alignItems: 'center', gap: 16,
                    flexWrap: 'wrap', fontSize: 12, color: '#4B5563', background: isForecast ? '#F0F9FF' : '#F9FAFB',
                    padding: '8px 14px', borderRadius: 8
                  }}>
                    {isForecast && a.predicted_days_to_stockout !== undefined && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Clock size={14} color="#0284C7" />
                        <span>Projected Stockout: <strong style={{ color: a.predicted_days_to_stockout <= 3 ? '#DC2626' : '#EA580C' }}>{a.predicted_days_to_stockout} days</strong> {a.predicted_stockout_date ? `(${a.predicted_stockout_date})` : ''}</span>
                      </div>
                    )}
                    {isForecast && a.recommended_reorder_quantity_kg > 0 && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Package size={14} color="#059669" />
                        <span>Recommended Reorder: <strong style={{ color: '#059669' }}>{a.recommended_reorder_quantity_kg} kg</strong></span>
                      </div>
                    )}
                    {isForecast && a.current_stock_kg !== undefined && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Package size={14} color="#4B5563" />
                        <span>Current Stock: <strong>{a.current_stock_kg} kg</strong></span>
                      </div>
                    )}
                    {!isForecast && a.shipment_id && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Truck size={14} color="#1D4ED8" />
                        <span>Shipment: <strong style={{ color: '#1D4ED8' }}>{a.shipment_id}</strong></span>
                      </div>
                    )}
                    {!isForecast && a.days_of_stock_remaining !== null && a.days_of_stock_remaining !== undefined && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Clock size={14} color="#D97706" />
                        <span>Stock Remaining (est.): <strong style={{ color: a.days_of_stock_remaining < 7 ? '#DC2626' : '#D97706' }}>{a.days_of_stock_remaining} days</strong></span>
                      </div>
                    )}
                    {!isForecast && a.delay_risk_score !== null && a.delay_risk_score !== undefined && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <AlertTriangle size={14} color="#EA580C" />
                        <span>Delay Risk: <strong style={{ color: '#EA580C' }}>{(a.delay_risk_score * 100).toFixed(0)}%</strong></span>
                      </div>
                    )}
                    {(a.affected_beneficiaries > 0 || a.beneficiaries_at_risk > 0) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Users size={14} color="#16A34A" />
                        <span>Beneficiaries Impacted: <strong style={{ color: '#16A34A' }}>{a.beneficiaries_at_risk || a.affected_beneficiaries}</strong></span>
                      </div>
                    )}
                    {a.source && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Layers size={14} color="#6B7280" />
                        <span>Source: <strong style={{ color: '#4B5563' }}>{a.source}</strong></span>
                      </div>
                    )}
                  </div>

                  {/* PROMINENT RECOMMENDED ACTION CALLOUT BOX */}
                  <div style={{
                    marginLeft: 6,
                    background: isForecast ? '#F0F9FF' : (isCompound ? '#FEF2F2' : '#FFFBEB'),
                    borderLeft: `4px solid ${isForecast ? '#0284C7' : (isCompound ? '#DC2626' : '#D97706')}`,
                    borderTop: `1px solid ${isForecast ? '#BAE6FD' : '#FDE68A'}`,
                    borderRight: `1px solid ${isForecast ? '#BAE6FD' : '#FDE68A'}`,
                    borderBottom: `1px solid ${isForecast ? '#BAE6FD' : '#FDE68A'}`,
                    borderRadius: 8,
                    padding: '12px 16px',
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 12
                  }}>
                    <ArrowRight size={18} color={isForecast ? '#0284C7' : (isCompound ? '#DC2626' : '#D97706')} style={{ marginTop: 2, flexShrink: 0 }} />
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: isForecast ? '#0369A1' : (isCompound ? '#991B1B' : '#92400E'), textTransform: 'uppercase', letterSpacing: 0.5 }}>
                        Recommended Action
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: isForecast ? '#075985' : (isCompound ? '#7F1D1D' : '#78350F'), marginTop: 2, lineHeight: 1.4 }}>
                        {a.recommended_action}
                      </div>
                    </div>
                  </div>

                  {/* Card Footer: Role & Details button */}
                  <div style={{ paddingLeft: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#F3F4F6', padding: '4px 10px', borderRadius: 8 }}>
                      <UserCheck size={14} color="#1D4ED8" />
                      <span style={{ fontSize: 11, fontWeight: 600, color: '#4B5563' }}>Responsible Role:</span>
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#1D4ED8' }}>{a.responsible_role}</span>
                    </div>

                    <button
                      onClick={() => handleViewDetail(a)}
                      className="btn btn-outline"
                      style={{ padding: '6px 12px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                    >
                      View Full Detail <ChevronRight size={13} />
                    </button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      )}

      {/* Alert Detail Modal */}
      {selectedAlert && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
        }}>
          <div style={{
            background: '#FFFFFF', borderRadius: 16, padding: 24, maxWidth: 640, width: '100%',
            boxShadow: '0 20px 60px rgba(0,0,0,0.2)', position: 'relative', maxHeight: '90vh', overflowY: 'auto'
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #E5E7EB', paddingBottom: 12, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#DC2626', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  ICDS Alert Orchestrator Audit
                </div>
                <h3 style={{ fontSize: 18, fontWeight: 800, color: '#111827', margin: '2px 0 0 0' }}>
                  {selectedAlert.alert_id}
                </h3>
              </div>
              <button
                onClick={() => { setSelectedAlert(null); setAlertDetail(null) }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280', padding: 4 }}
              >
                <X size={20} />
              </button>
            </div>

            {detailLoading ? (
              <div style={{ textAlign: 'center', padding: 30 }}>
                <RefreshCw size={24} className="spin" color="#1D4ED8" />
                <div style={{ fontSize: 13, color: '#6B7280', marginTop: 8 }}>Loading full alert details...</div>
              </div>
            ) : (
              <div>
                {/* Severity & Type Banner */}
                <div style={{ background: '#F9FAFB', borderRadius: 8, padding: 12, marginBottom: 16, border: '1px solid #F3F4F6' }}>
                  <div style={{ display: 'flex', gap: 8, marginBottom: 6, flexWrap: 'wrap' }}>
                    <span style={{ background: '#FEF2F2', color: '#DC2626', padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 800 }}>
                      Severity: {alertDetail?.severity || selectedAlert.severity}
                    </span>
                    <span style={{ background: '#DBEAFE', color: '#1D4ED8', padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 800 }}>
                      Type: {alertDetail?.alert_type || selectedAlert.alert_type}
                    </span>
                    {(alertDetail?.is_proactive || selectedAlert?.is_proactive) && (
                      <span style={{ background: '#E0F2FE', color: '#0369A1', padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 800 }}>
                        PROACTIVE FORECAST
                      </span>
                    )}
                    <span style={{ background: '#FEF3C7', color: '#92400E', padding: '2px 8px', borderRadius: 10, fontSize: 11, fontWeight: 800 }}>
                      Status: {alertDetail?.status || selectedAlert.status || 'Active'}
                    </span>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#111827', marginTop: 4 }}>
                    {alertDetail?.problem || selectedAlert.problem}
                  </div>
                </div>

                {/* Recommended Action Card */}
                <div style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 8, padding: 14, marginBottom: 16 }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: '#92400E', textTransform: 'uppercase' }}>
                    Recommended Action
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#78350F', marginTop: 4, lineHeight: 1.4 }}>
                    {alertDetail?.recommended_action || selectedAlert.recommended_action}
                  </div>
                </div>

                {/* DEDICATED FORECAST ANALYSIS SECTION IF FORECAST ALERT */}
                {(alertDetail?.alert_type === 'DEMAND_FORECAST_STOCKOUT' || selectedAlert?.alert_type === 'DEMAND_FORECAST_STOCKOUT' || alertDetail?.is_proactive || selectedAlert?.is_proactive) && (
                  <div style={{ background: '#F0F9FF', border: '1px solid #BAE6FD', borderRadius: 10, padding: 16, marginBottom: 16 }}>
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                      <div style={{ fontSize: 12, fontWeight: 800, color: '#0369A1', textTransform: 'uppercase', letterSpacing: 0.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                        <TrendingUp size={16} /> Forecast Analysis & Proactive Metrics
                      </div>
                      <span style={{ background: '#0284C7', color: '#FFFFFF', padding: '2px 8px', borderRadius: 10, fontSize: 10, fontWeight: 700 }}>
                        Priority 8 AI Engine
                      </span>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, fontSize: 12 }}>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>Daily Demand:</span>
                        <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>{alertDetail?.forecast_daily_demand_kg ?? selectedAlert.forecast_daily_demand_kg ?? 'N/A'} kg/day</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>7-Day Forecast:</span>
                        <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>{alertDetail?.forecast_7_day_demand_kg ?? selectedAlert.forecast_7_day_demand_kg ?? 'N/A'} kg</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>15-Day Forecast:</span>
                        <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>{alertDetail?.forecast_15_day_demand_kg ?? selectedAlert.forecast_15_day_demand_kg ?? 'N/A'} kg</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>30-Day Forecast:</span>
                        <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>{alertDetail?.forecast_30_day_demand_kg ?? selectedAlert.forecast_30_day_demand_kg ?? 'N/A'} kg</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>Stockout Horizon:</span>
                        <div style={{ fontWeight: 700, color: '#DC2626', marginTop: 2 }}>{alertDetail?.predicted_days_to_stockout ?? selectedAlert.predicted_days_to_stockout ?? 'N/A'} days</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>Predicted Stockout Date:</span>
                        <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>{alertDetail?.predicted_stockout_date ?? selectedAlert.predicted_stockout_date ?? 'N/A'}</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>Safety Stock (5-Day):</span>
                        <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>{alertDetail?.safety_stock_kg ?? selectedAlert.safety_stock_kg ?? 'N/A'} kg</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>Recommended Reorder:</span>
                        <div style={{ fontWeight: 700, color: '#059669', marginTop: 2 }}>{alertDetail?.recommended_reorder_quantity_kg ?? selectedAlert.recommended_reorder_quantity_kg ?? 'N/A'} kg</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>Forecast Confidence:</span>
                        <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>{alertDetail?.forecast_confidence ?? selectedAlert.forecast_confidence ?? 'High'}</div>
                      </div>
                      <div style={{ background: '#FFFFFF', padding: 8, borderRadius: 6, border: '1px solid #E0F2FE' }}>
                        <span style={{ color: '#0369A1' }}>Forecast ID Link:</span>
                        <div style={{ fontWeight: 700, color: '#0284C7', marginTop: 2 }}>{alertDetail?.forecast_id ?? selectedAlert.forecast_id ?? 'N/A'}</div>
                      </div>
                    </div>
                    <div style={{ fontSize: 11, color: '#0369A1', fontStyle: 'italic', marginTop: 10 }}>
                      Data derived from Priority 8 Hybrid Demand Model (AWC Distribution + POSHAN Quotas).
                    </div>
                  </div>
                )}

                {/* Details Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 12, marginBottom: 16 }}>
                  <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}>
                    <span style={{ color: '#6B7280' }}>Responsible Role:</span>
                    <div style={{ fontWeight: 700, color: '#1D4ED8', marginTop: 2 }}>
                      {alertDetail?.responsible_role || selectedAlert.responsible_role || 'Not available'}
                    </div>
                  </div>

                  <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}>
                    <span style={{ color: '#6B7280' }}>Beneficiaries at Risk:</span>
                    <div style={{ fontWeight: 700, color: '#16A34A', marginTop: 2 }}>
                      {alertDetail?.beneficiaries_at_risk ?? alertDetail?.affected_beneficiaries ?? selectedAlert.beneficiaries_at_risk ?? selectedAlert.affected_beneficiaries ?? 'Not available'}
                    </div>
                  </div>

                  <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}>
                    <span style={{ color: '#6B7280' }}>Commodity:</span>
                    <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>
                      {alertDetail?.commodity || selectedAlert.commodity || 'Not available'}
                    </div>
                  </div>

                  <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}>
                    <span style={{ color: '#6B7280' }}>Source:</span>
                    <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>
                      {alertDetail?.source || selectedAlert.source || 'Priority 6 Alert Orchestrator'}
                    </div>
                  </div>

                  <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}>
                    <span style={{ color: '#6B7280' }}>Current Stock:</span>
                    <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>
                      {alertDetail?.current_stock_kg !== undefined ? `${alertDetail.current_stock_kg} kg` : (selectedAlert.current_stock_kg !== undefined ? `${selectedAlert.current_stock_kg} kg` : 'N/A')}
                    </div>
                  </div>

                  <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}>
                    <span style={{ color: '#6B7280' }}>Integration Status:</span>
                    <div style={{ fontWeight: 700, color: '#059669', marginTop: 2 }}>
                      Active
                    </div>
                  </div>
                </div>

                {/* Location Hierarchy */}
                <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6, fontSize: 12, marginBottom: 16 }}>
                  <span style={{ color: '#6B7280' }}>Administrative Hierarchy Scope:</span>
                  <div style={{ fontWeight: 700, color: '#111827', marginTop: 2 }}>
                    District: {selectedAlert.district || 'N/A'} &bull; Project: {selectedAlert.icds_project || 'N/A'} &bull; Sector: {selectedAlert.sector || 'N/A'} &bull; AWC: {selectedAlert.anganwadi_id || 'N/A'} ({selectedAlert.anganwadi_name || 'N/A'})
                  </div>
                </div>
              </div>
            )}

            {/* Modal Footer */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
              <button
                onClick={() => { setSelectedAlert(null); setAlertDetail(null) }}
                className="btn btn-outline"
                style={{ padding: '8px 16px', fontSize: 13 }}
              >
                Close Audit Detail
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
