import React, { useEffect, useState, useCallback } from 'react'
import { api } from '../services/api'
import HierarchySelector from '../components/HierarchySelector'
import PageHeader from '../components/PageHeader'
import {
  Link2, Server, Database, Activity, RefreshCw, X, ShieldAlert,
  CheckCircle2, AlertCircle, Filter, Truck, Users, Package, ChevronRight, Layers, ArrowRight
} from 'lucide-react'
import { ICDS_COMMODITIES } from '../constants/commodities'

const CATEGORIES = [
  'Children (6m-3y)',
  'Children (3y-6y)',
  'Pregnant Women',
  'Lactating Mothers'
]

const STATUSES = ['Dispatched', 'Pending', 'In Transit', 'Delivered']

function KpiCard({ title, value, sub, icon: Icon, color, bg }) {
  return (
    <div style={{
      background: '#FFFFFF', borderRadius: 12, padding: '16px 20px',
      border: '1px solid #E5E7EB', boxShadow: '0 1px 3px rgba(0,0,0,0.05)',
      display: 'flex', alignItems: 'center', gap: 16
    }}>
      <div style={{
        width: 44, height: 44, borderRadius: 10, background: bg || '#F3F4F6',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: color || '#374151', flexShrink: 0
      }}>
        <Icon size={22} />
      </div>
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.5 }}>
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

export default function IntegrationDashboard() {
  // Hierarchy
  const [hierarchy, setHierarchy] = useState({ state: 'Andhra Pradesh', district: '', icds_project: '', sector: '', anganwadi_id: '' })
  
  // Filters
  const [commodity, setCommodity] = useState('')
  const [civilStatus, setCivilStatus] = useState('')
  const [poshanCategory, setPoshanCategory] = useState('')

  // Data states
  const [statusInfo, setStatusInfo] = useState(null)
  const [civilAllocations, setCivilAllocations] = useState([])
  const [civilTotal, setCivilTotal] = useState(0)
  const [poshanTotal, setPoshanTotal] = useState(0)
  const [poshanRecords, setPoshanRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // Modal State
  const [selectedCivil, setSelectedCivil] = useState(null)
  const [selectedPoshan, setSelectedPoshan] = useState(null)

  // Build params
  const buildCivilParams = useCallback(() => {
    const p = {}
    if (hierarchy.district) p.district = hierarchy.district
    if (hierarchy.icds_project) p.icds_project = hierarchy.icds_project
    if (hierarchy.sector) p.sector = hierarchy.sector
    if (hierarchy.anganwadi_id) p.anganwadi_id = hierarchy.anganwadi_id
    if (commodity) p.commodity = commodity
    if (civilStatus) p.status = civilStatus
    return p
  }, [hierarchy, commodity, civilStatus])

  const buildPoshanParams = useCallback(() => {
    const p = {}
    if (hierarchy.district) p.district = hierarchy.district
    if (hierarchy.icds_project) p.icds_project = hierarchy.icds_project
    if (hierarchy.sector) p.sector = hierarchy.sector
    if (hierarchy.anganwadi_id) p.anganwadi_id = hierarchy.anganwadi_id
    if (commodity) p.commodity = commodity
    if (poshanCategory) p.beneficiary_category = poshanCategory
    return p
  }, [hierarchy, commodity, poshanCategory])

  // Fetch all integration datasets
  const fetchData = useCallback(async () => {
    setLoading(true)
    setError(null)
    setCivilAllocations([])
    setPoshanRecords([])

    try {
      const [statusRes, civilRes, poshanRes] = await Promise.all([
        api.getIntegrationStatus(),
        api.getCivilSuppliesAllocations(buildCivilParams()),
        api.getPoshanBeneficiaries(buildPoshanParams())
      ])
      setStatusInfo(statusRes || null)
      setCivilAllocations(civilRes?.records || [])
      setPoshanRecords(poshanRes?.records || [])
      setCivilTotal(civilRes?.total || 0)
      setPoshanTotal(poshanRes?.total || 0)
    } catch (err) {
      console.error('Failed to fetch integration dashboard data:', err)
      setError('Unable to load Civil Supplies & POSHAN Tracker integration data.')
    } finally {
      setLoading(false)
    }
  }, [buildCivilParams, buildPoshanParams])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const handleResetFilters = () => {
    setHierarchy({ state: 'Andhra Pradesh', district: '', icds_project: '', sector: '', anganwadi_id: '' })
    setCommodity('')
    setCivilStatus('')
    setPoshanCategory('')
  }

  const isFiltered = !!(
    hierarchy.district || hierarchy.icds_project || hierarchy.sector || hierarchy.anganwadi_id ||
    commodity || civilStatus || poshanCategory
  )

  // Calculations for KPIs
  const totalDispatchedKg = civilAllocations.reduce((acc, r) => acc + (r.dispatched_quantity_kg || 0), 0)
  const totalQuotaKg = poshanRecords.reduce((acc, r) => acc + (r.monthly_quota_kg || 0), 0)
  const totalActiveBeneficiaries = poshanRecords.reduce((acc, r) => acc + (r.beneficiaries_active || 0), 0)

  return (
    <div style={{ paddingBottom: 40 }}>
      <PageHeader
        title="ICDS Civil Supplies & POSHAN Integration"
        subtitle="Monitor departmental allocation data, beneficiary enrollment, and integration connectivity status across Civil Supplies & POSHAN Tracker adapters."
        tag="INTEGRATION"
        actionButton={
          <button
            onClick={fetchData}
            disabled={loading}
            className="btn btn-outline"
            style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', fontSize: 13, background: '#FFFFFF' }}
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            Refresh Integration Data
          </button>
        }
      />

      {/* Hierarchy Selector Component */}
      <HierarchySelector value={hierarchy} onChange={setHierarchy} />

      {/* Attribute Filters Bar */}
      <div style={{
        background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 10,
        padding: '12px 16px', marginBottom: 20, display: 'flex', alignItems: 'center',
        gap: 12, flexWrap: 'wrap', boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#374151' }}>
          <Filter size={15} color="#4B5563" /> Department Filters:
        </div>

        {/* Commodity Filter */}
        <select
          value={commodity}
          onChange={e => setCommodity(e.target.value)}
          className="form-select"
          style={{ minWidth: 150, fontSize: 12 }}
        >
          <option value="">All Commodities</option>
          {ICDS_COMMODITIES.map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        {/* Civil Supplies Status */}
        <select
          value={civilStatus}
          onChange={e => setCivilStatus(e.target.value)}
          className="form-select"
          style={{ minWidth: 160, fontSize: 12 }}
        >
          <option value="">All Allocation Statuses</option>
          {STATUSES.map(s => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        {/* POSHAN Category */}
        <select
          value={poshanCategory}
          onChange={e => setPoshanCategory(e.target.value)}
          className="form-select"
          style={{ minWidth: 180, fontSize: 12 }}
        >
          <option value="">All Beneficiary Categories</option>
          {CATEGORIES.map(cat => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>

        {isFiltered && (
          <button
            onClick={handleResetFilters}
            className="btn btn-outline"
            style={{ padding: '6px 12px', fontSize: 12, color: '#DC2626', borderColor: '#FCA5A5', marginLeft: 'auto' }}
          >
            Clear Filters
          </button>
        )}
      </div>

      {/* System Status Section (Top Banner) */}
      {statusInfo && (
        <div style={{
          background: '#FFFFFF', borderRadius: 12, border: '1px solid #E5E7EB',
          padding: 20, marginBottom: 24, boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, borderBottom: '1px solid #F3F4F6', paddingBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Server size={20} color="#1D4ED8" />
              <h3 style={{ fontSize: 15, fontWeight: 700, color: '#111827', margin: 0 }}>
                Integration Adapter Health & Connection Status
              </h3>
            </div>
            <span style={{ fontSize: 11, color: '#6B7280' }}>
              Last Sync: <strong>{new Date(statusInfo.last_sync).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</strong>
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16 }}>
            <div style={{ background: '#F9FAFB', borderRadius: 8, padding: 12, border: '1px solid #E5E7EB' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase' }}>Overall Status</div>
              <div style={{ fontSize: 15, fontWeight: 800, color: '#16A34A', marginTop: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <CheckCircle2 size={16} /> {statusInfo.overall_status}
              </div>
              <div style={{ fontSize: 11, color: '#4B5563', marginTop: 2 }}>Mode: {statusInfo.integration_mode}</div>
            </div>

            <div style={{ background: '#F9FAFB', borderRadius: 8, padding: 12, border: '1px solid #E5E7EB' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase' }}>Civil Supplies Adapter</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#D97706', marginTop: 4 }}>
                {statusInfo.adapters?.civil_supplies?.status}
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', marginTop: 2 }}>
                Connected: Standby
              </div>
            </div>

            <div style={{ background: '#F9FAFB', borderRadius: 8, padding: 12, border: '1px solid #E5E7EB' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase' }}>POSHAN Tracker Adapter</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#D97706', marginTop: 4 }}>
                {statusInfo.adapters?.poshan_tracker?.status}
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', marginTop: 2 }}>
                Connected: Standby
              </div>
            </div>

            <div style={{ background: '#F9FAFB', borderRadius: 8, padding: 12, border: '1px solid #E5E7EB' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase' }}>Hierarchy & Data Mapping</div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#16A34A', marginTop: 4 }}>
                {statusInfo.hierarchy_mapping}
              </div>
              <div style={{ fontSize: 11, color: '#4B5563', marginTop: 2 }}>Shipments & Distribution Linked</div>
            </div>
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E5E7EB', padding: 40, textAlign: 'center', marginBottom: 20 }}>
          <RefreshCw size={28} className="spin" color="#1D4ED8" style={{ marginBottom: 12 }} />
          <div style={{ fontSize: 15, fontWeight: 700, color: '#111827' }}>Loading Integration Datasets...</div>
          <div style={{ fontSize: 13, color: '#6B7280', marginTop: 4 }}>Fetching Civil Supplies MLS allocations and POSHAN beneficiary registers.</div>
        </div>
      )}

      {/* Error Alert State */}
      {!loading && error && (
        <div style={{ background: '#FEF2F2', border: '1px solid #FCA5A5', borderRadius: 12, padding: 20, marginBottom: 20, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <AlertCircle size={24} color="#DC2626" />
            <div>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#991B1B' }}>Unable to load integration data.</div>
              <div style={{ fontSize: 12, color: '#B91C1C', marginTop: 2 }}>{error}</div>
            </div>
          </div>
          <button onClick={fetchData} className="btn btn-primary" style={{ padding: '8px 16px', fontSize: 13, background: '#DC2626' }}>
            Retry
          </button>
        </div>
      )}

      {/* KPI Cards Grid */}
      {!loading && !error && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
          <KpiCard
            title="Civil Supplies Allocations"
            value={civilTotal}
            sub="MLS dispatch records"
            icon={Truck}
            color="#1D4ED8"
            bg="#DBEAFE"
          />
          <KpiCard
            title="Dispatched Quantity"
            value={`${(totalDispatchedKg / 1000).toFixed(1)} MT`}
            sub={`${totalDispatchedKg.toLocaleString()} kg allocated`}
            icon={Package}
            color="#0284C7"
            bg="#E0F2FE"
          />
          <KpiCard
            title="POSHAN Registrations"
            value={poshanTotal}
            sub="AWC beneficiary logs"
            icon={Users}
            color="#C026D3"
            bg="#FAE8FF"
          />
          <KpiCard
            title="POSHAN Monthly Quota"
            value={`${(totalQuotaKg / 1000).toFixed(1)} MT`}
            sub={`${totalQuotaKg.toLocaleString()} kg total quota`}
            icon={Database}
            color="#059669"
            bg="#D1FAE5"
          />
          <KpiCard
            title="Active Beneficiaries"
            value={totalActiveBeneficiaries.toLocaleString()}
            sub="Enrolled Individuals"
            icon={Users}
            color="#D97706"
            bg="#FEF3C7"
          />
          <KpiCard
            title="Connected Systems"
            value="0 / 2"
            sub="Standby"
            icon={Link2}
            color="#6B7280"
            bg="#F3F4F6"
          />
        </div>
      )}

      {/* Cross-System Linkage Architectural Chain */}
      {!loading && !error && (
        <div style={{
          background: '#FFFFFF', border: '1px solid #E5E7EB', borderRadius: 12,
          padding: 16, marginBottom: 24, boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
        }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={16} color="#1D4ED8" /> End-to-End Departmental Integration Architecture:
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, overflowX: 'auto', paddingBottom: 6, fontSize: 11, fontWeight: 700 }}>
            <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '6px 12px', borderRadius: 8, border: '1px solid #BFDBFE' }}>
              Civil Supplies Dept
            </span>
            <ArrowRight size={14} color="#9CA3AF" />
            <span style={{ background: '#F0FDF4', color: '#16A34A', padding: '6px 12px', borderRadius: 8, border: '1px solid #BBF7D0' }}>
              MLS Point Allocation
            </span>
            <ArrowRight size={14} color="#9CA3AF" />
            <span style={{ background: '#FEF3C7', color: '#92400E', padding: '6px 12px', borderRadius: 8, border: '1px solid #FDE68A' }}>
              ICDS Shipment (P2)
            </span>
            <ArrowRight size={14} color="#9CA3AF" />
            <span style={{ background: '#F3E8FF', color: '#7C3AED', padding: '6px 12px', borderRadius: 8, border: '1px solid #DDD6FE' }}>
              AWC Inventory (P4)
            </span>
            <ArrowRight size={14} color="#9CA3AF" />
            <span style={{ background: '#FAE8FF', color: '#C026D3', padding: '6px 12px', borderRadius: 8, border: '1px solid #F5D0FE' }}>
              POSHAN Beneficiary Register (P5)
            </span>
            <ArrowRight size={14} color="#9CA3AF" />
            <span style={{ background: '#FEF2F2', color: '#DC2626', padding: '6px 12px', borderRadius: 8, border: '1px solid #FCA5A5' }}>
              ICDS Alert Center (P6)
            </span>
          </div>
        </div>
      )}

      {/* Section 1: Civil Supplies MLS Allocations Table */}
      {!loading && !error && (
        <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E5E7EB', padding: 20, marginBottom: 24, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Truck size={20} color="#1D4ED8" />
              <h3 style={{ fontSize: 16, fontWeight: 700, color: '#111827', margin: 0 }}>
                Civil Supplies — MLS Allocation & Dispatch ({civilTotal > civilAllocations.length ? `${civilAllocations.length} of ${civilTotal}, delayed first` : civilTotal})
              </h3>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '3px 10px', borderRadius: 12, fontSize: 11, fontWeight: 700 }}>
                Source: Civil Supplies Department
              </span>
            </div>
          </div>

          {civilAllocations.length === 0 ? (
            <div style={{ padding: '30px 20px', textAlign: 'center', color: '#6B7280' }}>
              No department data yet: Civil Supplies allocations appear here once a feed or file is shared.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#F9FAFB', borderBottom: '1px solid #E5E7EB', color: '#4B5563', fontWeight: 700 }}>
                    <th style={{ padding: '10px 12px' }}>Allocation ID</th>
                    <th style={{ padding: '10px 12px' }}>Shipment ID</th>
                    <th style={{ padding: '10px 12px' }}>Commodity</th>
                    <th style={{ padding: '10px 12px' }}>MLS Point</th>
                    <th style={{ padding: '10px 12px' }}>FPS</th>
                    <th style={{ padding: '10px 12px' }}>Destination AWC</th>
                    <th style={{ padding: '10px 12px' }}>District / Project</th>
                    <th style={{ padding: '10px 12px' }}>Dispatched Qty</th>
                    <th style={{ padding: '10px 12px' }}>Status</th>
                    <th style={{ padding: '10px 12px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {civilAllocations.map((r, idx) => (
                    <tr key={r.allocation_id || idx} style={{ borderBottom: '1px solid #F3F4F6' }}>
                      <td style={{ padding: '10px 12px', fontWeight: 700, color: '#111827' }}>{r.allocation_id}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ background: '#DBEAFE', color: '#1D4ED8', padding: '2px 8px', borderRadius: 8, fontWeight: 700 }}>
                          {r.shipment_id}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px', fontWeight: 700, color: '#1D4ED8' }}>{r.commodity}</td>
                      <td style={{ padding: '10px 12px', color: '#4B5563' }}>{r.mls_point}</td>
                      <td style={{ padding: '10px 12px', color: '#4B5563' }}>{r.fp_shop}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 600 }}>{r.destination_awc}</td>
                      <td style={{ padding: '10px 12px', color: '#6B7280' }}>{r.district} &bull; {r.icds_project}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 700 }}>{r.dispatched_quantity_kg} kg</td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{
                          background: r.status === 'Dispatched' || r.status === 'Delivered' ? '#D1FAE5' : '#FEF3C7',
                          color: r.status === 'Dispatched' || r.status === 'Delivered' ? '#059669' : '#D97706',
                          padding: '2px 8px', borderRadius: 10, fontWeight: 700, fontSize: 11
                        }}>
                          {r.status}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <button onClick={() => setSelectedCivil(r)} className="btn btn-outline" style={{ padding: '4px 8px', fontSize: 11 }}>
                          Detail
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Section 2: POSHAN Tracker Beneficiaries Table */}
      {!loading && !error && (
        <div style={{ background: '#FFFFFF', borderRadius: 12, border: '1px solid #E5E7EB', padding: 20, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Users size={20} color="#C026D3" />
              <h3 style={{ fontSize: 16, fontWeight: 700, color: '#111827', margin: 0 }}>
                POSHAN Tracker — Beneficiary Enrollment ({poshanTotal > poshanRecords.length ? `${poshanRecords.length} of ${poshanTotal}` : poshanTotal})
              </h3>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <span style={{ background: '#FAE8FF', color: '#C026D3', padding: '3px 10px', borderRadius: 12, fontSize: 11, fontWeight: 700 }}>
                Source: POSHAN Tracker
              </span>
            </div>
          </div>

          {poshanRecords.length === 0 ? (
            <div style={{ padding: '30px 20px', textAlign: 'center', color: '#6B7280' }}>
              No department data yet: POSHAN beneficiary records appear here once distribution to beneficiaries is recorded.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12, textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#F9FAFB', borderBottom: '1px solid #E5E7EB', color: '#4B5563', fontWeight: 700 }}>
                    <th style={{ padding: '10px 12px' }}>Registration ID</th>
                    <th style={{ padding: '10px 12px' }}>AWC</th>
                    <th style={{ padding: '10px 12px' }}>District / Project</th>
                    <th style={{ padding: '10px 12px' }}>Beneficiary Category</th>
                    <th style={{ padding: '10px 12px' }}>Registered</th>
                    <th style={{ padding: '10px 12px' }}>Active</th>
                    <th style={{ padding: '10px 12px' }}>Monthly Quota</th>
                    <th style={{ padding: '10px 12px' }}>Commodity</th>
                    <th style={{ padding: '10px 12px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {poshanRecords.map((r, idx) => (
                    <tr key={r.registration_id || idx} style={{ borderBottom: '1px solid #F3F4F6' }}>
                      <td style={{ padding: '10px 12px', fontWeight: 700, color: '#111827' }}>{r.registration_id}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 600 }}>{r.anganwadi_id} ({r.anganwadi_name})</td>
                      <td style={{ padding: '10px 12px', color: '#6B7280' }}>{r.district} &bull; {r.icds_project}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 700, color: '#C026D3' }}>{r.beneficiary_category}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 700 }}>{r.beneficiaries_registered}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 700, color: '#16A34A' }}>{r.beneficiaries_active}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 700 }}>{r.monthly_quota_kg} kg</td>
                      <td style={{ padding: '10px 12px', fontWeight: 700, color: '#1D4ED8' }}>{r.commodity}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <button onClick={() => setSelectedPoshan(r)} className="btn btn-outline" style={{ padding: '4px 8px', fontSize: 11 }}>
                          Detail
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Civil Supplies Detail Modal */}
      {selectedCivil && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 24, maxWidth: 540, width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #E5E7EB', paddingBottom: 12, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#1D4ED8', textTransform: 'uppercase' }}>Civil Supplies Allocation Record</div>
                <h3 style={{ fontSize: 18, fontWeight: 800, color: '#111827', margin: '2px 0 0 0' }}>{selectedCivil.allocation_id}</h3>
              </div>
              <button onClick={() => setSelectedCivil(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280' }}><X size={20} /></button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 12, marginBottom: 16 }}>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Shipment ID:</span><div style={{ fontWeight: 700, color: '#1D4ED8' }}>{selectedCivil.shipment_id}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Commodity:</span><div style={{ fontWeight: 700 }}>{selectedCivil.commodity}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>MLS Point:</span><div style={{ fontWeight: 700 }}>{selectedCivil.mls_point}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>FP Shop:</span><div style={{ fontWeight: 700 }}>{selectedCivil.fp_shop}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Destination AWC:</span><div style={{ fontWeight: 700 }}>{selectedCivil.destination_awc} ({selectedCivil.anganwadi_name})</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Dispatched Qty:</span><div style={{ fontWeight: 700, color: '#16A34A' }}>{selectedCivil.dispatched_quantity_kg} kg</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Hierarchy Scope:</span><div style={{ fontWeight: 700 }}>{selectedCivil.district} &bull; {selectedCivil.icds_project} &bull; {selectedCivil.sector}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Source & Mode:</span><div style={{ fontWeight: 700 }}>{selectedCivil.source_system} ({selectedCivil.integration_mode})</div></div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={() => setSelectedCivil(null)} className="btn btn-outline" style={{ padding: '8px 16px', fontSize: 13 }}>Close Detail</button>
            </div>
          </div>
        </div>
      )}

      {/* POSHAN Detail Modal */}
      {selectedPoshan && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div style={{ background: '#FFFFFF', borderRadius: 16, padding: 24, maxWidth: 540, width: '100%', boxShadow: '0 20px 60px rgba(0,0,0,0.2)' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid #E5E7EB', paddingBottom: 12, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#C026D3', textTransform: 'uppercase' }}>POSHAN Tracker Registration Record</div>
                <h3 style={{ fontSize: 18, fontWeight: 800, color: '#111827', margin: '2px 0 0 0' }}>{selectedPoshan.registration_id}</h3>
              </div>
              <button onClick={() => setSelectedPoshan(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#6B7280' }}><X size={20} /></button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 12, marginBottom: 16 }}>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>AWC ID & Name:</span><div style={{ fontWeight: 700 }}>{selectedPoshan.anganwadi_id} ({selectedPoshan.anganwadi_name})</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Category:</span><div style={{ fontWeight: 700, color: '#C026D3' }}>{selectedPoshan.beneficiary_category}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Registered Beneficiaries:</span><div style={{ fontWeight: 700 }}>{selectedPoshan.beneficiaries_registered}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Active Beneficiaries:</span><div style={{ fontWeight: 700, color: '#16A34A' }}>{selectedPoshan.beneficiaries_active}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Monthly Quota:</span><div style={{ fontWeight: 700 }}>{selectedPoshan.monthly_quota_kg} kg ({selectedPoshan.commodity})</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Hierarchy Scope:</span><div style={{ fontWeight: 700 }}>{selectedPoshan.district} &bull; {selectedPoshan.icds_project} &bull; {selectedPoshan.sector}</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>Source System:</span><div style={{ fontWeight: 700 }}>{selectedPoshan.source_system} ({selectedPoshan.integration_mode})</div></div>
              <div style={{ background: '#F9FAFB', padding: 10, borderRadius: 6 }}><span style={{ color: '#6B7280' }}>PII Exposure:</span><div style={{ fontWeight: 700, color: '#16A34A' }}>None (Aggregate counts only)</div></div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button onClick={() => setSelectedPoshan(null)} className="btn btn-outline" style={{ padding: '8px 16px', fontSize: 13 }}>Close Detail</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
