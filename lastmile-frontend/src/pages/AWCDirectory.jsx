import { useState, useEffect, useCallback } from 'react'
import { api } from '../services/api'
import { DEMO_MODE } from '../config/demo'
import PageHeader from '../components/PageHeader'
import {
  Search, Filter, ChevronLeft, ChevronRight, X, Building,
  MapPin, CheckCircle, AlertTriangle, Layers, Info, ShieldCheck, Clock
} from 'lucide-react'

export default function AWCDirectory() {
  const [districts, setDistricts] = useState([])
  const [projects, setProjects] = useState([])
  const [blocks, setBlocks] = useState([])
  const [gps, setGps] = useState([])

  const [selectedDistrict, setSelectedDistrict] = useState('')
  const [selectedProject, setSelectedProject] = useState('')
  const [selectedBlock, setSelectedBlock] = useState('')
  const [selectedGp, setSelectedGp] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

  const [awcs, setAwcs] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [limit, setLimit] = useState(25)
  const [loading, setLoading] = useState(true)

  // Modal detail
  const [selectedAwcId, setSelectedAwcId] = useState(null)
  const [awcDetail, setAwcDetail] = useState(null)
  const [modalLoading, setModalLoading] = useState(false)

  // 1. Load initial districts from real hierarchy
  useEffect(() => {
    api.getRealHierarchy({ level: 'district' })
      .then(res => setDistricts(res.items || []))
      .catch(err => console.error('Failed to load districts:', err))
  }, [])

  // 2. Cascading project options
  useEffect(() => {
    if (!selectedDistrict) {
      setProjects([])
      setSelectedProject('')
      return
    }
    api.getRealHierarchy({ level: 'project', parent: selectedDistrict })
      .then(res => setProjects(res.items || []))
      .catch(() => setProjects([]))
  }, [selectedDistrict])

  // 3. Cascading block options
  useEffect(() => {
    if (!selectedProject && !selectedDistrict) {
      setBlocks([])
      setSelectedBlock('')
      return
    }
    const parent = selectedProject || selectedDistrict
    api.getRealHierarchy({ level: 'block', parent })
      .then(res => setBlocks(res.items || []))
      .catch(() => setBlocks([]))
  }, [selectedDistrict, selectedProject])

  // 4. Cascading GP options
  useEffect(() => {
    if (!selectedBlock) {
      setGps([])
      setSelectedGp('')
      return
    }
    api.getRealHierarchy({ level: 'gp', parent: selectedBlock })
      .then(res => setGps(res.items || []))
      .catch(() => setGps([]))
  }, [selectedBlock])

  // 5. Fetch AWC page data
  const fetchAwcs = useCallback(async () => {
    setLoading(true)
    try {
      const params = {
        district: selectedDistrict,
        project: selectedProject,
        block: selectedBlock,
        gp: selectedGp,
        q: searchQuery,
        limit,
        offset: page * limit
      }
      const res = await api.getRealAwcList(params)
      setAwcs(res.data || [])
      setTotal(res.total || 0)
    } catch (err) {
      console.error('Failed to fetch AWCs:', err)
      setAwcs([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [selectedDistrict, selectedProject, selectedBlock, selectedGp, searchQuery, page, limit])

  useEffect(() => {
    fetchAwcs()
  }, [fetchAwcs])

  // Reset page when filters change
  const handleFilterChange = (setter) => (val) => {
    setter(val)
    setPage(0)
  }

  // Fetch modal details
  const openDetail = async (awcId) => {
    setSelectedAwcId(awcId)
    setModalLoading(true)
    try {
      const res = await api.getRealAwcDetail(awcId)
      setAwcDetail(res)
    } catch (err) {
      console.error('Failed to load AWC details:', err)
      setAwcDetail(null)
    } finally {
      setModalLoading(false)
    }
  }

  const totalPages = Math.ceil(total / limit)

  return (
    <div>
      <PageHeader
        title="Statewide Anganwadi Directory"
        subtitle="Search and inspect every Anganwadi centre in Andhra Pradesh, by district, project and sector"
        tag="WD&CW AWC MASTER"
      />

      {/* Filter and Search Bar */}
      <div className="card" style={{ marginBottom: 20, padding: 16 }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {/* Search box */}
          <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 200 }}>
            <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: '#9CA3AF' }} />
            <input
              type="text"
              placeholder="Search by AWC Name or ID..."
              value={searchQuery}
              onChange={e => handleFilterChange(setSearchQuery)(e.target.value)}
              className="form-input"
              style={{ paddingLeft: 36, width: '100%' }}
            />
          </div>

          {/* District */}
          <select
            value={selectedDistrict}
            onChange={e => {
              handleFilterChange(setSelectedDistrict)(e.target.value)
              setSelectedProject('')
              setSelectedBlock('')
              setSelectedGp('')
            }}
            className="form-select"
            style={{ flex: '1 1 180px' }}
          >
            <option value="">All Districts ({districts.length})</option>
            {districts.map(d => <option key={d} value={d}>{d}</option>)}
          </select>

          {/* Project */}
          <select
            value={selectedProject}
            onChange={e => {
              handleFilterChange(setSelectedProject)(e.target.value)
              setSelectedBlock('')
              setSelectedGp('')
            }}
            className="form-select"
            style={{ flex: '1 1 180px' }}
            disabled={!selectedDistrict && projects.length === 0}
          >
            <option value="">All Projects</option>
            {projects.map(p => <option key={p} value={p}>{p}</option>)}
          </select>

          {/* Block / Mandal */}
          <select
            value={selectedBlock}
            onChange={e => {
              handleFilterChange(setSelectedBlock)(e.target.value)
              setSelectedGp('')
            }}
            className="form-select"
            style={{ flex: '1 1 180px' }}
            disabled={!selectedDistrict && !selectedProject}
          >
            <option value="">All Mandals / Blocks</option>
            {blocks.map(b => <option key={b} value={b}>{b}</option>)}
          </select>

          {/* Gram Panchayat */}
          <select
            value={selectedGp}
            onChange={e => handleFilterChange(setSelectedGp)(e.target.value)}
            className="form-select"
            style={{ flex: '1 1 180px' }}
            disabled={!selectedBlock}
          >
            <option value="">All Gram Panchayats</option>
            {gps.map(g => <option key={g} value={g}>{g}</option>)}
          </select>

          {/* Clear Button */}
          {(selectedDistrict || selectedProject || selectedBlock || selectedGp || searchQuery) && (
            <button
              onClick={() => {
                setSelectedDistrict('')
                setSelectedProject('')
                setSelectedBlock('')
                setSelectedGp('')
                setSearchQuery('')
                setPage(0)
              }}
              className="btn btn-outline"
              style={{ fontSize: 12, padding: '8px 14px' }}
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Directory Table Card */}
      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        <div style={{
          padding: '14px 20px',
          borderBottom: '1px solid #E5E7EB',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: '#F8FAFC'
        }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>
            {total.toLocaleString()} Anganwadi Centers Found
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 12, color: '#64748B' }}>Rows per page:</span>
            <select
              value={limit}
              onChange={e => { setLimit(Number(e.target.value)); setPage(0) }}
              className="form-select"
              style={{ width: 75, padding: '4px 8px', fontSize: 12 }}
            >
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#64748B' }}>
            <div className="loading-spinner" style={{ width: 28, height: 28, margin: '0 auto 12px' }} />
            Loading Anganwadi records...
          </div>
        ) : awcs.length === 0 ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#94A3B8' }}>
            No Anganwadi Centers match your filter criteria.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="data-table" style={{ width: '100%' }}>
              <thead>
                <tr>
                  <th>AWC ID</th>
                  <th>Center Name</th>
                  <th>District (2025)</th>
                  <th>Project / Mandal</th>
                  <th>Gram Panchayat</th>
                  <th>Beneficiaries</th>
                  <th>Infrastructure</th>
                  <th>Geo Conf</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {awcs.map(a => {
                  const confBg = a.geo_confidence === 'high' ? '#DCFCE7' : a.geo_confidence === 'medium' ? '#FEF3C7' : '#FEE2E2'
                  const confText = a.geo_confidence === 'high' ? '#166534' : a.geo_confidence === 'medium' ? '#92400E' : '#991B1B'
                  return (
                    <tr
                      key={a.awc_id}
                      onClick={() => openDetail(a.awc_id)}
                      style={{ cursor: 'pointer', transition: 'background 0.15s' }}
                      onMouseEnter={e => e.currentTarget.style.background = '#F1F5F9'}
                      onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                    >
                      <td style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: 12, color: '#0369A1' }}>
                        {a.awc_id}
                      </td>
                      <td style={{ fontWeight: 600 }}>{a.awc_name}</td>
                      <td>
                        <span style={{ fontWeight: 600, color: '#0F172A' }}>{a.district}</span>
                        {a.district_26 && a.district_26 !== a.district && (
                          <span style={{ fontSize: 10, color: '#64748B', display: 'block' }}>
                            (prev: {a.district_26})
                          </span>
                        )}
                      </td>
                      <td>
                        <div style={{ fontSize: 12 }}>{a.project}</div>
                        <div style={{ fontSize: 11, color: '#64748B' }}>{a.block}</div>
                      </td>
                      <td style={{ fontSize: 12 }}>{a.gram_panchayat}</td>
                      <td style={{ fontWeight: 700, textAlign: 'right' }}>
                        {a.total_beneficiaries == null ? '—' : a.total_beneficiaries.toLocaleString()}
                      </td>
                      <td style={{ fontSize: 11 }}>
                        <span title={`Electricity: ${a.electricity}`} style={{ marginRight: 6 }}>
                          ⚡ {a.electricity == null ? '—' : a.electricity === 'YES' ? '✓' : '✗'}
                        </span>
                        <span title={`Drinking Water: ${a.drinking_water}`} style={{ marginRight: 6 }}>
                          💧 {a.drinking_water == null ? '—' : a.drinking_water === 'YES' ? '✓' : '✗'}
                        </span>
                        <span title={`Toilet: ${a.toilet}`}>
                          🚻 {a.toilet == null ? '—' : a.toilet === 'YES' ? '✓' : '✗'}
                        </span>
                      </td>
                      <td>
                        <span style={{
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 9999,
                          background: confBg,
                          color: confText,
                          textTransform: 'uppercase'
                        }}>
                          {a.geo_confidence || 'NONE'}
                        </span>
                      </td>
                      <td>
                        <button
                          onClick={e => { e.stopPropagation(); openDetail(a.awc_id) }}
                          className="btn btn-outline"
                          style={{ padding: '3px 8px', fontSize: 11 }}
                        >
                          Details
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div style={{
          padding: '12px 20px',
          borderTop: '1px solid #E5E7EB',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: '#F8FAFC',
          fontSize: 12,
          color: '#64748B'
        }}>
          <div>
            Showing {Math.min(total, page * limit + 1).toLocaleString()} to {Math.min(total, (page + 1) * limit).toLocaleString()} of {total.toLocaleString()} AWCs
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button
              onClick={() => setPage(p => Math.max(0, p - 1))}
              disabled={page === 0}
              className="btn btn-outline"
              style={{ padding: '4px 10px', fontSize: 12 }}
            >
              <ChevronLeft size={14} /> Prev
            </button>
            <span style={{ padding: '0 8px', fontWeight: 600 }}>
              Page {page + 1} of {Math.max(1, totalPages)}
            </span>
            <button
              onClick={() => setPage(p => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
              className="btn btn-outline"
              style={{ padding: '4px 10px', fontSize: 12 }}
            >
              Next <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>

      {/* Detail Modal */}
      {selectedAwcId && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(15, 23, 42, 0.6)',
          zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
        }}>
          <div style={{
            background: '#FFFFFF', borderRadius: 16, maxWidth: 680, width: '100%',
            maxHeight: '90vh', overflowY: 'auto', padding: 24, boxShadow: '0 25px 50px -12px rgba(0,0,0,0.25)',
            position: 'relative'
          }}>
            <button
              onClick={() => { setSelectedAwcId(null); setAwcDetail(null) }}
              style={{ position: 'absolute', top: 16, right: 16, background: 'none', border: 'none', cursor: 'pointer', color: '#64748B' }}
            >
              <X size={20} />
            </button>

            {modalLoading || !awcDetail ? (
              <div style={{ padding: 40, textAlign: 'center' }}>
                <div className="loading-spinner" style={{ width: 28, height: 28, margin: '0 auto 12px' }} />
                Loading center profile...
              </div>
            ) : (
              <div>
                {/* Modal Header */}
                <div style={{ marginBottom: 16 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
                    <span style={{ fontFamily: 'monospace', fontWeight: 800, color: '#0369A1', fontSize: 14 }}>
                      {awcDetail.awc.awc_id}
                    </span>
                    <span style={{
                      fontSize: 11, fontWeight: 700, padding: '2px 8px', borderRadius: 9999,
                      background: awcDetail.awc.geo_confidence === 'high' ? '#DCFCE7' : '#FEF3C7',
                      color: awcDetail.awc.geo_confidence === 'high' ? '#166534' : '#92400E'
                    }}>
                      Confidence: {awcDetail.awc.geo_confidence || 'NONE'}
                    </span>
                  </div>
                  <h3 style={{ fontSize: 20, fontWeight: 800, color: '#0F172A', margin: '4px 0' }}>
                    {awcDetail.awc.awc_name}
                  </h3>
                  <div style={{ fontSize: 13, color: '#64748B' }}>
                    {awcDetail.awc.district} District &bull; {awcDetail.awc.project} &bull; {awcDetail.awc.block} &bull; GP: {awcDetail.awc.gram_panchayat}
                  </div>
                </div>

                {/* Coords & Infrastructure Grid */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 18 }}>
                  <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, fontSize: 12 }}>
                    <div style={{ fontWeight: 700, color: '#475569', marginBottom: 4 }}>GPS Location</div>
                    <div>Latitude: <strong>{awcDetail.awc.lat?.toFixed?.(6) ?? awcDetail.awc.lat}</strong></div>
                    <div>Longitude: <strong>{awcDetail.awc.lon?.toFixed?.(6) ?? awcDetail.awc.lon}</strong></div>
                    <div>Source: {awcDetail.awc.geo_source === 'department' ? 'AWC master' : (awcDetail.awc.geo_source || 'No GPS point')}</div>
                  </div>
                  <div style={{ background: '#F8FAFC', padding: 12, borderRadius: 8, fontSize: 12 }}>
                    <div style={{ fontWeight: 700, color: '#475569', marginBottom: 4 }}>Infrastructure</div>
                    {awcDetail.awc.electricity == null ? (
                      <div style={{ color: '#64748B' }}>No department data yet</div>
                    ) : (
                      <>
                        <div>Building: {awcDetail.awc.build_type || '—'}</div>
                        <div>Electricity: {awcDetail.awc.electricity}</div>
                        <div>Drinking Water: {awcDetail.awc.drinking_water}</div>
                        <div>Toilet: {awcDetail.awc.toilet}</div>
                      </>
                    )}
                  </div>
                </div>

                {/* Beneficiary Breakdown */}
                {awcDetail.awc.total_beneficiaries == null ? (
                  <div style={{ background: '#EFF6FF', padding: 14, borderRadius: 10, marginBottom: 18, fontSize: 12, color: '#1E40AF' }}>
                    <strong>Beneficiaries:</strong> no department data yet (the AWC master has no beneficiary counts).
                  </div>
                ) : (
                <div style={{ background: '#EFF6FF', padding: 14, borderRadius: 10, marginBottom: 18 }}>
                  <div style={{ fontSize: 12, fontWeight: 800, color: '#1E40AF', marginBottom: 8 }}>
                    BENEFICIARY DEMAND &amp; ALLOCATION (Total: {awcDetail.awc.total_beneficiaries?.toLocaleString()})
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, fontSize: 11, textAlign: 'center' }}>
                    <div style={{ background: '#fff', padding: 6, borderRadius: 6 }}>
                      <div style={{ color: '#64748B' }}>Pregnant</div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{awcDetail.awc.pw_count ?? 0}</div>
                    </div>
                    <div style={{ background: '#fff', padding: 6, borderRadius: 6 }}>
                      <div style={{ color: '#64748B' }}>Lactating</div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{awcDetail.awc.lm_count ?? 0}</div>
                    </div>
                    <div style={{ background: '#fff', padding: 6, borderRadius: 6 }}>
                      <div style={{ color: '#64748B' }}>Children 6m-3y</div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{awcDetail.awc.child_6m_3_count ?? 0}</div>
                    </div>
                    <div style={{ background: '#fff', padding: 6, borderRadius: 6 }}>
                      <div style={{ color: '#64748B' }}>Children 3y-6y</div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{awcDetail.awc.child_3y_6_count ?? 0}</div>
                    </div>
                  </div>
                </div>
                )}

                {/* Department Sample Records if present */}
                {(awcDetail.bskit?.length > 0 || awcDetail.eggs?.length > 0) && (
                  <div style={{ marginTop: 16 }}>
                    <h4 style={{ fontSize: 13, fontWeight: 700, color: '#0F172A', marginBottom: 8 }}>
                      Linked Department Supply Records
                    </h4>
                    {awcDetail.bskit?.map((b, i) => (
                      <div key={i} style={{ background: '#F1F5F9', padding: 10, borderRadius: 8, fontSize: 12, marginBottom: 6 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                          <strong>{b.ItemType}</strong>
                          <span style={{ fontWeight: 700, color: b.delivery_status === 'DELIVERED' ? '#166534' : '#DC2626' }}>
                            {b.delivery_status}
                          </span>
                        </div>
                        <div style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>
                          Indent: {b.IndentQty} | Dispatched: {b.DispatchQty} | Received: {b.ReceivedQty} | Supplier: {b.SupplierName}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
