import { useEffect, useState } from 'react'
import { api } from '../services/api'

// District -> project -> sector, from the department's AWC master (GET /routes/districts).
let cache = null
function loadAreas() {
  if (!cache) cache = api.getRouteDistricts().catch(e => { cache = null; throw e })
  return cache
}

// eslint-disable-next-line react-refresh/only-export-components
export const EMPTY_FILTERS = { district: '', project: '', sector_id: '', commodity: '' }

// Query params for the planning endpoints (empty values are dropped by the api helpers).
// eslint-disable-next-line react-refresh/only-export-components
export function filterParams(f) {
  return { district: f.district, project: f.project, sector_id: f.sector_id, commodity: f.commodity }
}

/**
 * Area and commodity filters for the planning screens.
 * value: { district, project, sector_id, commodity }; onChange receives the new value.
 * showCommodity: false hides the commodity select.
 */
export default function PlanningFilters({ value = EMPTY_FILTERS, onChange, showCommodity = true, children }) {
  const [areas, setAreas] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    loadAreas().then(d => setAreas(d || [])).catch(() => setError('Could not load districts.'))
  }, [])

  const sectors = areas.find(a => a.district === value.district)?.sectors || []
  const projects = [...new Set(sectors.map(s => s.project))].sort()
  const projectSectors = sectors.filter(s => s.project === value.project)
  const set = (patch) => onChange({ ...value, ...patch })

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div className="card-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12, alignItems: 'end' }}>
        <div className="form-group">
          <label className="form-label">District</label>
          <select className="form-control" value={value.district}
            onChange={e => set({ district: e.target.value, project: '', sector_id: '' })}>
            <option value="">All districts</option>
            {areas.map(a => <option key={a.district}>{a.district}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Project</label>
          <select className="form-control" value={value.project} disabled={!value.district}
            onChange={e => set({ project: e.target.value, sector_id: '' })}>
            <option value="">All projects</option>
            {projects.map(p => <option key={p}>{p}</option>)}
          </select>
        </div>
        <div className="form-group">
          <label className="form-label">Sector</label>
          <select className="form-control" value={value.sector_id} disabled={!value.project}
            onChange={e => set({ sector_id: e.target.value })}>
            <option value="">All sectors</option>
            {projectSectors.map(s => <option key={s.sector_id} value={s.sector_id}>{s.sector} ({s.awcs} AWCs)</option>)}
          </select>
        </div>
        {showCommodity && (
          <div className="form-group">
            <label className="form-label">Commodity</label>
            <select className="form-control" value={value.commodity} onChange={e => set({ commodity: e.target.value })}>
              <option value="">Eggs and BS kits</option>
              <option>Eggs</option>
              <option>BS Kit</option>
            </select>
          </div>
        )}
        {children}
        {error && <div style={{ fontSize: 12, color: '#B91C1C' }}>{error}</div>}
      </div>
    </div>
  )
}
