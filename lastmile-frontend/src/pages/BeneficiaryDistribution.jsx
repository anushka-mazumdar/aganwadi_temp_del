import React, { useEffect, useState, useCallback } from 'react'
import { api } from '../services/api'
import HierarchySelector from '../components/HierarchySelector'
import PageHeader from '../components/PageHeader'
import {
  Users, CheckCircle, Clock, AlertTriangle, Package,
  Filter, RefreshCw, X, Truck, Layers, Search, FileText, ChevronRight
} from 'lucide-react'
import { ICDS_COMMODITIES } from '../constants/commodities'

const BENEFICIARY_CATEGORIES = [
  'Children (6m-3y)',
  'Children (3y-6y)',
  'Pregnant Women',
  'Lactating Mothers'
]

const STATUS_BADGE = {
  Completed: { bg: '#DCFCE7', text: '#16A34A', border: '#86EFAC', label: 'Completed' },
  'In Progress': { bg: '#DBEAFE', text: '#1D4ED8', border: '#93C5FD', label: 'In Progress' },
  Pending: { bg: '#FEE2E2', text: '#DC2626', border: '#FCA5A5', label: 'Pending' }
}

function ProgressCoverageBar({ percentage }) {
  const pct = Math.min(Math.max(percentage || 0, 0), 100)
  const barColor = pct === 100 ? '#16A34A' : pct >= 50 ? '#1D4ED8' : pct > 0 ? '#EA580C' : '#9CA3AF'
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 100 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, fontWeight: 700 }}>
        <span>{pct.toFixed(1)}%</span>
      </div>
      <div style={{ width: '100%', height: 6, background: '#E5E7EB', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: barColor, borderRadius: 3, transition: 'width 0.3s ease' }} />
      </div>
    </div>
  )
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
        <div style={{ fontSize: 12, fontWeight: 600, color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.5 }}>
          {title}
        </div>
        <div style={{ fontSize: 22, fontWeight: 800, color: '#111827', marginTop: 2 }}>
          {value}
        </div>
        {sub && <div style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>{sub}</div>}
      </div>
    </div>
  )
}

export default function BeneficiaryDistribution() {
  // Filters
  const [hierarchy, setHierarchy] = useState({ state: 'Andhra Pradesh', district: '', icds_project: '', sector: '', anganwadi_id: '' })
  const [commodity, setCommodity] = useState('')
  const [beneficiaryCategory, setBeneficiaryCategory] = useState('')
  const [distributionStatus, setDistributionStatus] = useState('')

  // State
  const [records, setRecords] = useState([])
  const [summary, setSummary] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Modal / Detail state
  const [selectedRecord, setSelectedRecord] = useState(null)
  const [awcDetail, setAwcDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)

  // Combined params builder
  const buildParams = useCallback(() => {
    const p = {}
    if (hierarchy.district) p.district = hierarchy.district
    if (hierarchy.icds_project) p.icds_project = hierarchy.icds_project
    if (hierarchy.sector) p.sector = hierarchy.sector
    if (hierarchy.anganwadi_id) p.anganwadi_id = hierarchy.anganwadi_id
    if (commodity) p.commodity = commodity
    if (beneficiaryCategory) p.beneficiary_category = beneficiaryCategory
    if (distributionStatus) p.distribution_status = distributionStatus
    return p
  }, [hierarchy, commodity, beneficiaryCategory, distributionStatus])

  // Fetch distribution data and summary
  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    setRecords([])
    setSummary(null)

    const params = buildParams()
    try {
      const [listRes, summaryRes] = await Promise.all([
        api.getIcdsDistribution(params),
        api.getIcdsDistributionSummary(params)
      ])
      setRecords(listRes || [])
      setSummary(summaryRes || null)
    } catch (err) {
      console.error('Failed to fetch ICDS distribution data:', err)
      setError('Unable to load beneficiary distribution data. Please check connection and retry.')
    } finally {
      setLoading(false)
    }
  }, [buildParams])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  // Reset all filters
  const handleResetFilters = () => {
    setHierarchy({ state: 'Andhra Pradesh', district: '', icds_project: '', sector: '', anganwadi_id: '' })
    setCommodity('')
    setBeneficiaryCategory('')
    setDistributionStatus('')
  }

  // Open detail view for a distribution record
  const handleViewRecord = async (record) => {
    setSelectedRecord(record)
    setAwcDetail(null)
    setDetailLoading(true)
    try {
      if (record.anganwadi_id) {
        const awcRes = await api.getIcdsDistributionByAwc(record.anganwadi_id)
        setAwcDetail(awcRes)
      }
    } catch (err) {
      console.error('Failed to load AWC details:', err)
    } finally {
      setDetailLoading(false)
    }
  }

  const isFiltered = !!(
    hierarchy.district || hierarchy.icds_project || hierarchy.sector || hierarchy.anganwadi_id ||
    commodity || beneficiaryCategory || distributionStatus
  )

  return (
    <div style={{ paddingBottom: 40 }}>
      <PageHeader
        title="ICDS Beneficiary Distribution Tracking"
        subtitle="Monitor commodity distribution progress, beneficiary coverage %, and AWC stock balances across the administrative hierarchy."
        tag="DISTRIBUTION"
        actionButton={
          <button
            onClick={fetchData}
            disabled={loading}
            className="btn btn-outline"
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 13, background: '#FFFFFF' }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh Data
          </button>
        }
      />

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

        {/* Commodity filter */}
        <select
          value={commodity}
          onChange={e => setCommodity(e.target.value)}
          className="form-select"
          style={{ minWidth: 160, fontSize: 12 }}
        >
          <option value="">All Commodities</option>
          {ICDS_COMMODITIES.map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        {/* Beneficiary Category filter */}
        <select
          value={beneficiaryCategory}
          onChange={e => setBeneficiaryCategory(e.target.value)}
          className="form-select"
          style={{ minWidth: 180, fontSize: 12 }}
        >
          <option value="">All Beneficiary Categories</option>
          {BENEFICIARY_CATEGORIES.map(cat => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>

        {/* Distribution Status filter */}
        <select
          value={distributionStatus}
          onChange={e => setDistributionStatus(e.target.value)}
          className="form-select"
          style={{ minWidth: 150, fontSize: 12 }}
        >
          <option value="">All Statuses</option>
          <option value="Completed">Completed</option>
          <option value="In Progress">In Progress</option>
          <option value="Pending">Pending</option>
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
          <div style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>Loading Beneficiary Distribution Data...</div>
          <div style={{ fontSize: 13, color: '#6B7280', marginTop: 4 }}>
            Fetching scope records and dynamic metrics from backend.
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
              <div style={{ fontSize: 14, fontWeight: 700, color: '#991B1B' }}>{error}</div>
              <div style={{ fontSize: 12, color: '#B91C1C', marginTop: 2 }}>
                Please check network connectivity or backend API server status.
              </div>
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
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 16,
          marginBottom: 24
        }}>
          <KpiCard
            title="Beneficiaries Targeted"
            value={summary.total_beneficiaries_targeted.toLocaleString()}
            sub="Across selected scope"
            icon={Users}
            color="#1D4ED8"
            bg="#DBEAFE"
          />
          <KpiCard
            title="Beneficiaries Served"
            value={summary.total_beneficiaries_served.toLocaleString()}
            sub="Successfully covered"
            icon={CheckCircle}
            color="#16A34A"
            bg="#DCFCE7"
          />
          <KpiCard
            title="Distribution Coverage"
            value={`${summary.distribution_coverage_percentage}%`}
            sub="Served / Targeted ratio"
            icon={Layers}
            color="#7C3AED"
            bg="#F3E8FF"
          />
          <KpiCard
            title="Quantity Distributed"
            value={summary.total_quantity_received ? `${Math.round(summary.total_quantity_distributed / summary.total_quantity_received * 100)}%` : '--'}
            sub="Of stock received at AWCs"
            icon={Package}
            color="#059669"
            bg="#D1FAE5"
          />
          <KpiCard
            title="Stock Remaining"
            value={summary.total_quantity_received ? `${Math.round(summary.total_stock_remaining / summary.total_quantity_received * 100)}%` : '--'}
            sub="Of stock received, still at AWCs"
            icon={Clock}
            color="#D97706"
            bg="#FEF3C7"
          />
          <KpiCard
            title="Completed"
            value={summary.completed_distributions}
            sub="Distribution finished"
            icon={CheckCircle}
            color="#16A34A"
            bg="#DCFCE7"
          />
          <KpiCard
            title="In Progress"
            value={summary.in_progress_distributions}
            sub="Currently underway"
            icon={RefreshCw}
            color="#1D4ED8"
            bg="#DBEAFE"
          />
          <KpiCard
            title="Pending Distributions"
            value={summary.pending_distributions}
            sub="Awaiting AWC receipt"
            icon={AlertTriangle}
            color="#DC2626"
            bg="#FEE2E2"
          />
        </div>
      )}

      {/* Main Records Table or Empty State */}
      {!loading && !error && (
        <div style={{
          background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 12,
          padding: 20, boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <FileText size={18} color="#1D4ED8" />
              <h3 style={{ fontSize: 16, fontWeight: 700, color: '#111827', margin: 0 }}>
                Distribution Records ({records.length})
              </h3>
            </div>
            {isFiltered && (
              <span style={{ fontSize: 12, color: '#6B7280', fontStyle: 'italic' }}>
                Filtered view active
              </span>
            )}
          </div>

          {records.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '40px 20px', background: '#F9FAFB', borderRadius: 8 }}>
              <Package size={36} color="#9CA3AF" style={{ marginBottom: 10 }} />
              <div style={{ fontSize: 15, fontWeight: 700, color: '#374151' }}>
                No department data yet on distribution to beneficiaries.
              </div>
              <div style={{ fontSize: 13, color: '#6B7280', marginTop: 4, maxWidth: 460, margin: '4px auto 16px' }}>
                The department inventory logs stop at receipt at the AWC. This page fills in once hand-out to beneficiaries is recorded (worker app or a department file).
              </div>
              {isFiltered && (
                <button onClick={handleResetFilters} className="btn btn-outline" style={{ fontSize: 12 }}>
                  Reset Filters
                </button>
              )}
            </div>
          ) : (
            <div className="table-container" style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#F9FAFB', borderBottom: '2px solid #E5E7EB', textAlign: 'left', color: '#4B5563', fontWeight: 700 }}>
                    <th style={{ padding: '10px 12px' }}>Distribution ID</th>
                    <th style={{ padding: '10px 12px' }}>AWC &amp; Scope</th>
                    <th style={{ padding: '10px 12px' }}>Commodity</th>
                    <th style={{ padding: '10px 12px' }}>Beneficiary Category</th>
                    <th style={{ padding: '10px 12px' }}>Served / Targeted</th>
                    <th style={{ padding: '10px 12px' }}>Coverage %</th>
                    <th style={{ padding: '10px 12px' }}>Quantity (Rec / Dist / Rem)</th>
                    <th style={{ padding: '10px 12px' }}>Status</th>
                    <th style={{ padding: '10px 12px' }}>Shipment Link</th>
                    <th style={{ padding: '10px 12px', textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => {
                    const badge = STATUS_BADGE[r.distribution_status] || STATUS_BADGE['Pending']
                    return (
                      <tr key={r.distribution_id} style={{ borderBottom: '1px solid #F3F4F6', height: 48 }}>
                        <td style={{ padding: '10px 12px', fontWeight: 700, color: '#1D4ED8' }}>
                          {r.distribution_id}
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <div style={{ fontWeight: 700, color: '#111827' }}>{r.anganwadi_name || r.anganwadi_id}</div>
                          <div style={{ fontSize: 11, color: '#6B7280' }}>
                            {r.district} &rarr; {r.icds_project} &rarr; {r.sector}
                          </div>
                        </td>
                        <td style={{ padding: '10px 12px', fontWeight: 600, color: '#374151' }}>
                          {r.commodity}
                        </td>
                        <td style={{ padding: '10px 12px', color: '#4B5563' }}>
                          {r.beneficiary_category}
                        </td>
                        <td style={{ padding: '10px 12px', fontWeight: 700 }}>
                          {r.beneficiaries_served} / {r.beneficiaries_targeted}
                        </td>
                        <td style={{ padding: '10px 12px', minWidth: 120 }}>
                          <ProgressCoverageBar percentage={r.distribution_percentage} />
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 12 }}>
                          <div><span style={{ color: '#059669', fontWeight: 600 }}>Rec:</span> {r.quantity_received_kg} {r.unit || 'kg'}</div>
                          <div><span style={{ color: '#1D4ED8', fontWeight: 600 }}>Dist:</span> {r.quantity_distributed_kg} {r.unit || 'kg'}</div>
                          <div><span style={{ color: '#D97706', fontWeight: 600 }}>Rem:</span> {r.stock_remaining_kg} {r.unit || 'kg'}</div>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{
                            background: badge.bg, color: badge.text, border: `1px solid ${badge.border}`,
                            padding: '3px 9px', borderRadius: 12, fontSize: 11, fontWeight: 700, display: 'inline-block'
                          }}>
                            {badge.label}
                          </span>
                        </td>
                        <td style={{ padding: '10px 12px' }}>
                          {r.shipment_id ? (
                            <span style={{
                              background: '#F3F4F6', color: '#1F2937', border: '1px solid #D1D5DB',
                              padding: '2px 8px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                              display: 'inline-flex', alignItems: 'center', gap: 4
                            }}>
                              <Truck size={11} color="#4B5563" /> {r.shipment_id}
                            </span>
                          ) : (
                            <span style={{ fontSize: 11, color: '#9CA3AF', fontStyle: 'italic' }}>
                              Standalone record
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                          <button
                            onClick={() => handleViewRecord(r)}
                            className="btn btn-outline"
                            style={{ padding: '4px 10px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}
                          >
                            Details <ChevronRight size={12} />
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Record & AWC Detail Modal */}
      {selectedRecord && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000,
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
        }}>
          <div style={{
            background: '#FFFFFF', borderRadius: 16, padding: 24, maxWidth: 650, width: '100%',
            boxShadow: '0 20px 60px rgba(0,0,0,0.2)', position: 'relative', maxHeight: '90vh', overflowY: 'auto'
          }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #E5E7EB', paddingBottom: 12, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#1D4ED8', textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  Distribution Detail &amp; AWC Audit
                </div>
                <h3 style={{ fontSize: 18, fontWeight: 800, color: '#111827', margin: '2px 0 0 0' }}>
                  {selectedRecord.distribution_id} &mdash; {selectedRecord.anganwadi_name}
                </h3>
              </div>
              <button
                onClick={() => { setSelectedRecord(null); setAwcDetail(null) }}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280', padding: 4 }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Hierarchy Context */}
            <div style={{ background: '#F9FAFB', borderRadius: 8, padding: 12, marginBottom: 16, border: '1px solid #F3F4F6' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase', marginBottom: 4 }}>
                Administrative Scope
              </div>
              <div style={{ fontSize: 13, fontWeight: 600, color: '#111827' }}>
                State: {selectedRecord.state} &bull; District: {selectedRecord.district} &bull; Project: {selectedRecord.icds_project} &bull; Sector: {selectedRecord.sector} &bull; AWC: {selectedRecord.anganwadi_id}
              </div>
            </div>

            {/* Main Record Stats */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
              <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#166534' }}>COMMODITY &amp; CATEGORY</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#14532D', marginTop: 2 }}>{selectedRecord.commodity}</div>
                <div style={{ fontSize: 12, color: '#15803D', marginTop: 2 }}>Target: {selectedRecord.beneficiary_category}</div>
              </div>

              <div style={{ background: '#EFF6FF', border: '1px solid #BFDBFE', borderRadius: 8, padding: 12 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#1E40AF' }}>BENEFICIARY COVERAGE</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#1E3A8A', marginTop: 2 }}>
                  {selectedRecord.beneficiaries_served} / {selectedRecord.beneficiaries_targeted} served
                </div>
                <div style={{ fontSize: 12, color: '#1D4ED8', marginTop: 2 }}>
                  Coverage: {selectedRecord.distribution_percentage}%
                </div>
              </div>
            </div>

            {/* Stock Quantities breakdown */}
            <div style={{ background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 8, padding: 12, marginBottom: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 8 }}>
                Stock Quantities Breakdown
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, textAlign: 'center' }}>
                <div style={{ background: '#F9FAFB', padding: 8, borderRadius: 6 }}>
                  <div style={{ fontSize: 10, color: '#6B7280' }}>Received</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#059669' }}>{selectedRecord.quantity_received_kg} {selectedRecord.unit || 'kg'}</div>
                </div>
                <div style={{ background: '#F9FAFB', padding: 8, borderRadius: 6 }}>
                  <div style={{ fontSize: 10, color: '#6B7280' }}>Distributed</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#1D4ED8' }}>{selectedRecord.quantity_distributed_kg} {selectedRecord.unit || 'kg'}</div>
                </div>
                <div style={{ background: '#F9FAFB', padding: 8, borderRadius: 6 }}>
                  <div style={{ fontSize: 10, color: '#6B7280' }}>Stock Remaining</div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#D97706' }}>{selectedRecord.stock_remaining_kg} {selectedRecord.unit || 'kg'}</div>
                </div>
              </div>
            </div>

            {/* Linkage & Status information */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#F9FAFB', padding: 12, borderRadius: 8, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 11, color: '#6B7280', fontWeight: 600 }}>Shipment Linkage</div>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#111827', marginTop: 2 }}>
                  {selectedRecord.shipment_id ? (
                    <span style={{ color: '#1D4ED8', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Truck size={14} /> Linked Shipment: {selectedRecord.shipment_id}
                    </span>
                  ) : (
                    <span style={{ color: '#6B7280', fontStyle: 'italic' }}>
                      Shipment linkage unavailable / standalone distribution
                    </span>
                  )}
                </div>
              </div>

              <div>
                <div style={{ fontSize: 11, color: '#6B7280', fontWeight: 600, textAlign: 'right' }}>Distribution Status</div>
                <div style={{ marginTop: 2 }}>
                  <span style={{
                    background: STATUS_BADGE[selectedRecord.distribution_status]?.bg || '#F3F4F6',
                    color: STATUS_BADGE[selectedRecord.distribution_status]?.text || '#1F2937',
                    border: `1px solid ${STATUS_BADGE[selectedRecord.distribution_status]?.border || '#D1D5DB'}`,
                    padding: '3px 10px', borderRadius: 12, fontSize: 12, fontWeight: 700
                  }}>
                    {selectedRecord.distribution_status}
                  </span>
                </div>
              </div>
            </div>

            {/* AWC Full History Sub-section if loaded */}
            {detailLoading ? (
              <div style={{ fontSize: 12, color: '#6B7280', textAlign: 'center', padding: 12 }}>
                <RefreshCw size={14} className="spin" /> Loading AWC history...
              </div>
            ) : awcDetail && (
              <div style={{ borderTop: '1px solid #E5E7EB', paddingTop: 12 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#111827', marginBottom: 8 }}>
                  Complete Distribution History for {awcDetail.anganwadi_name} ({awcDetail.distributions?.length} records)
                </div>
                <div style={{ maxHeight: 180, overflowY: 'auto', border: '1px solid #E5E7EB', borderRadius: 6 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                    <thead style={{ background: '#F9FAFB' }}>
                      <tr>
                        <th style={{ padding: '6px 8px', textAlign: 'left' }}>ID</th>
                        <th style={{ padding: '6px 8px', textAlign: 'left' }}>Commodity</th>
                        <th style={{ padding: '6px 8px', textAlign: 'left' }}>Category</th>
                        <th style={{ padding: '6px 8px', textAlign: 'left' }}>Coverage</th>
                        <th style={{ padding: '6px 8px', textAlign: 'left' }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {awcDetail.distributions?.map(d => (
                        <tr key={d.distribution_id} style={{ borderBottom: '1px solid #F3F4F6' }}>
                          <td style={{ padding: '6px 8px', fontWeight: 600 }}>{d.distribution_id}</td>
                          <td style={{ padding: '6px 8px' }}>{d.commodity}</td>
                          <td style={{ padding: '6px 8px' }}>{d.beneficiary_category}</td>
                          <td style={{ padding: '6px 8px' }}>{d.beneficiaries_served}/{d.beneficiaries_targeted} ({d.distribution_percentage}%)</td>
                          <td style={{ padding: '6px 8px', fontWeight: 700 }}>{d.distribution_status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Modal Close Button */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
              <button
                onClick={() => { setSelectedRecord(null); setAwcDetail(null) }}
                className="btn btn-outline"
                style={{ padding: '8px 16px', fontSize: 13 }}
              >
                Close Audit View
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
