import { useState, useEffect } from 'react'
import { api } from '../services/api'
import { Filter, RefreshCw, Layers } from 'lucide-react'
import { DEMO_MODE } from '../config/demo'

const DEMO_ROLES = [
  { key: 'state', label: 'State Official (AP)' },
  { key: 'district', label: 'District Official (DCDA / DPA)' },
  { key: 'project', label: 'Project Official (BCA)' },
  { key: 'sector', label: 'Sector Supervisor' },
  { key: 'aww', label: 'Anganwadi Worker (AWW)' },
]

export default function HierarchySelector({ value = {}, onChange }) {
  const [useRealData, setUseRealData] = useState(true)
  const [realDistricts, setRealDistricts] = useState([])
  const [realProjects, setRealProjects] = useState([])
  const [realBlocks, setRealBlocks] = useState([])
  const [fallbackHierarchy, setFallbackHierarchy] = useState(null)
  const [loading, setLoading] = useState(true)

  const selectedState = value.state || 'Andhra Pradesh'
  const selectedDistrict = value.district || ''
  const selectedProject = value.icds_project || ''
  const selectedSector = value.sector || ''
  const selectedAwc = value.anganwadi_id || ''
  const selectedRole = value.role || 'state'

  // 1. Initial fetch: try real hierarchy, fall back to demo hierarchy
  useEffect(() => {
    let isMounted = true
    setLoading(true)

    api.getRealHierarchy({ level: 'district' })
      .then(res => {
        if (!isMounted) return
        if (res?.items && res.items.length > 0) {
          setRealDistricts(res.items)
          setUseRealData(true)
        } else {
          throw new Error('No real districts returned')
        }
      })
      .catch(() => {
        if (!isMounted) return
        // Fall back to old demo hierarchy
        setUseRealData(false)
        api.getIcdsHierarchy()
          .then(data => { if (isMounted) setFallbackHierarchy(data) })
          .catch(e => console.error('Fallback hierarchy also failed:', e))
      })
      .finally(() => {
        if (isMounted) setLoading(false)
      })

    return () => { isMounted = false }
  }, [])

  // 2. Cascading fetch for projects when real data is active
  useEffect(() => {
    if (!useRealData || !selectedDistrict) {
      setRealProjects([])
      return
    }
    api.getRealHierarchy({ level: 'project', parent: selectedDistrict })
      .then(res => setRealProjects(res.items || []))
      .catch(() => setRealProjects([]))
  }, [useRealData, selectedDistrict])

  // 3. Cascading fetch for blocks/sectors when real data is active
  useEffect(() => {
    if (!useRealData || !selectedProject) {
      setRealBlocks([])
      return
    }
    api.getRealHierarchy({ level: 'block', parent: selectedProject })
      .then(res => setRealBlocks(res.items || []))
      .catch(() => setRealBlocks([]))
  }, [useRealData, selectedProject])

  // Fallback options
  const fallbackDistricts = fallbackHierarchy?.districts || []
  const currentFbDist = fallbackDistricts.find(d => d.name.toLowerCase() === selectedDistrict.toLowerCase())
  const fallbackProjects = currentFbDist?.projects || []
  const currentFbProj = fallbackProjects.find(p => p.name.toLowerCase() === selectedProject.toLowerCase())
  const fallbackSectors = currentFbProj?.sectors || []

  // Final options
  const districtOptions = useRealData ? realDistricts : fallbackDistricts.map(d => d.name)
  const projectOptions = useRealData ? realProjects : fallbackProjects.map(p => p.name)
  const sectorOptions = useRealData ? realBlocks : fallbackSectors.map(s => s.name)

  const handleRoleChange = (newRole) => {
    let nextVal = { ...value, role: newRole, state: 'Andhra Pradesh' }
    if (newRole === 'state') {
      nextVal.district = ''
      nextVal.icds_project = ''
      nextVal.sector = ''
      nextVal.anganwadi_id = ''
    } else if (newRole === 'district' && !nextVal.district && districtOptions.length > 0) {
      nextVal.district = districtOptions[0]
      nextVal.icds_project = ''
      nextVal.sector = ''
      nextVal.anganwadi_id = ''
    }
    onChange?.(nextVal)
  }

  const handleDistrictChange = (dName) => {
    onChange?.({
      ...value,
      district: dName,
      icds_project: '',
      sector: '',
      anganwadi_id: ''
    })
  }

  const handleProjectChange = (pName) => {
    onChange?.({
      ...value,
      icds_project: pName,
      sector: '',
      anganwadi_id: ''
    })
  }

  const handleSectorChange = (sName) => {
    onChange?.({
      ...value,
      sector: sName,
      anganwadi_id: ''
    })
  }

  const handleClear = () => {
    onChange?.({
      state: 'Andhra Pradesh',
      district: '',
      icds_project: '',
      sector: '',
      anganwadi_id: '',
      role: selectedRole
    })
  }

  const isFiltered = !!(selectedDistrict || selectedProject || selectedSector || selectedAwc)

  return (
    <div style={{
      background: '#FFFFFF',
      border: '1px solid #E5E7EB',
      borderRadius: 10,
      padding: '12px 16px',
      marginBottom: 16,
      boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
    }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Layers size={16} color="#0284C7" />
          <span style={{ fontSize: 13, fontWeight: 700, color: '#111827' }}>
            Administrative Hierarchy Filter
          </span>
          <span style={{
            fontSize: 10,
            fontWeight: 700,
            padding: '2px 8px',
            borderRadius: 9999,
            background: useRealData ? '#E0F2FE' : '#FEF3C7',
            color: useRealData ? '#0369A1' : '#92400E'
          }}>
            {useRealData ? '26 Districts' : 'Hierarchy (Fallback)'}
          </span>
          {loading && (
            <span style={{ fontSize: 11, color: '#9CA3AF', display: 'flex', alignItems: 'center', gap: 4 }}>
              <RefreshCw size={11} className="spin" /> Loading hierarchy...
            </span>
          )}
        </div>

        {/* Demo Monitoring Role Selector */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#F9FAFB', padding: '4px 10px', borderRadius: 8, border: '1px solid #F3F4F6' }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: '#6B7280', textTransform: 'uppercase', letterSpacing: 0.5 }}>
            Monitoring Scope:
          </span>
          <select
            value={selectedRole}
            onChange={e => handleRoleChange(e.target.value)}
            style={{ border: 'none', background: 'transparent', fontSize: 11, fontWeight: 700, color: '#1D4ED8', cursor: 'pointer', outline: 'none' }}
          >
            {DEMO_ROLES.map(r => (
              <option key={r.key} value={r.key}>{r.label}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Cascading Dropdowns Bar */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        {/* State */}
        <select
          value={selectedState}
          disabled
          className="form-select"
          style={{ minWidth: 140, background: '#F3F4F6', color: '#374151', cursor: 'not-allowed' }}
        >
          <option value="Andhra Pradesh">Andhra Pradesh</option>
        </select>

        {/* District */}
        <select
          value={selectedDistrict}
          onChange={e => handleDistrictChange(e.target.value)}
          className="form-select"
          style={{ minWidth: 160 }}
          disabled={loading}
        >
          <option value="">All Districts ({districtOptions.length})</option>
          {districtOptions.map(d => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>

        {/* Project */}
        <select
          value={selectedProject}
          onChange={e => handleProjectChange(e.target.value)}
          className="form-select"
          style={{ minWidth: 160 }}
          disabled={loading || !selectedDistrict}
        >
          <option value="">All Projects</option>
          {projectOptions.map(p => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>

        {/* Sector / Block */}
        <select
          value={selectedSector}
          onChange={e => handleSectorChange(e.target.value)}
          className="form-select"
          style={{ minWidth: 160 }}
          disabled={loading || !selectedProject}
        >
          <option value="">All Sectors / Mandals</option>
          {sectorOptions.map(s => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        {/* Clear Button */}
        {isFiltered && (
          <button
            onClick={handleClear}
            className="btn btn-outline"
            style={{ padding: '6px 12px', fontSize: 12, marginLeft: 'auto' }}
          >
            Reset Hierarchy
          </button>
        )}
      </div>
    </div>
  )
}
