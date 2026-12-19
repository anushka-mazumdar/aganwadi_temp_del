import React, { useEffect, useState, useCallback, Fragment } from 'react'
import { api } from '../services/api'
import { DEMO_MODE } from '../config/demo'
import { RefreshCw, Package, Truck, CheckCircle, AlertTriangle, Clock, X, ChevronDown, ChevronUp, Layers, MapPin, Eye } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import { formatSupplyType } from '../constants/commodities'

import { MapContainer, TileLayer, useMap } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
if (typeof window !== 'undefined') {
  window.L = L
}
import 'leaflet.markercluster'
import 'leaflet.markercluster/dist/MarkerCluster.css'
import 'leaflet.markercluster/dist/MarkerCluster.Default.css'
import { TRACKED_COMMODITIES } from '../constants/commodities'

// ---------------------------------------------------------------------------
// Helpers for the original live-feed tab
// ---------------------------------------------------------------------------
const STATUS_COLOR = {
  In_Transit: '#1D4ED8',
  Dispatched: '#F5A800',
  Delivered: '#16A34A',
  Delayed: '#DC2626',
}

function RiskIndicator({ score }) {
  const color = score > 0.6 ? '#DC2626' : score > 0.4 ? '#EA580C' : score > 0.2 ? '#F5A800' : '#16A34A'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
      <div style={{ width: 80, height: 5, background: '#E5E7EB', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{ width: `${score * 100}%`, height: '100%', background: color, borderRadius: 3 }} />
      </div>
      <span style={{ fontSize: 11, fontWeight: 600, color }}>{(score * 100).toFixed(0)}%</span>
    </div>
  )
}

// ---------------------------------------------------------------------------
// ICDS — stage progress bar
// ---------------------------------------------------------------------------
const STAGE_STATUS_COLOR = {
  'On Time':  { bg: '#D1FAE5', text: '#065F46', dot: '#16A34A' },
  'Delayed':  { bg: '#FEE2E2', text: '#7F1D1D', dot: '#DC2626' },
  'Delivered':{ bg: '#DBEAFE', text: '#1E3A5F', dot: '#1D4ED8' },
}
// Overdue dispatches have no 'risk' left: show how late they are instead.
const lateText = (h) => h == null ? 'Late' : h < 48 ? `${Math.round(h)} h late` : `${Math.round(h / 24)} days late`

const RISK_COLOR = (r) => r > 0.6 ? '#DC2626' : r > 0.4 ? '#EA580C' : r > 0.2 ? '#F5A800' : '#16A34A'

function StageProgress({ journey }) {
  const total = journey.length
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 0, flex: 1, minWidth: 200 }}>
      {journey.map((step, i) => {
        const isLast = i === total - 1
        const dotColor = step.done ? '#16A34A' : step.delayed ? '#DC2626' : step.active ? '#F5A800' : '#D1D5DB'
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', flex: isLast ? 0 : 1 }}>
            <div title={step.event} style={{
              width: 14, height: 14, borderRadius: '50%', background: dotColor,
              border: step.active ? '2px solid #92400E' : '2px solid transparent',
              flexShrink: 0, cursor: 'help',
              boxShadow: step.active ? '0 0 0 3px #FEF3C7' : 'none'
            }} />
            {!isLast && (
              <div style={{
                flex: 1, height: 3,
                background: step.done ? '#16A34A' : step.delayed ? '#FCA5A5' : '#E5E7EB',
                borderRadius: 2
              }} />
            )}
          </div>
        )
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Shipment detail modal
// ---------------------------------------------------------------------------
function ShipmentModal({ shipment, onClose }) {
  if (!shipment) return null
  const sc = STAGE_STATUS_COLOR[shipment.status] || STAGE_STATUS_COLOR['On Time']
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', zIndex: 1000,
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20
    }}>
      <div style={{
        background: '#fff', borderRadius: 16, padding: 28, maxWidth: 560, width: '100%',
        boxShadow: '0 20px 60px rgba(0,0,0,0.2)', position: 'relative', maxHeight: '90vh', overflowY: 'auto'
      }}>
        <button onClick={onClose} style={{
          position: 'absolute', top: 14, right: 14, background: 'none', border: 'none',
          cursor: 'pointer', color: '#6B7280'
        }}><X size={18} /></button>

        {/* Header */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <span style={{ fontFamily: 'monospace', fontSize: 13, fontWeight: 700, color: '#374151' }}>
              {shipment.shipment_id}
            </span>
            <span style={{
              fontSize: 11, fontWeight: 700, padding: '3px 10px', borderRadius: 20,
              background: sc.bg, color: sc.text
            }}>{shipment.status}</span>
          </div>
          <div style={{ fontSize: 18, fontWeight: 700, color: '#111827' }}>{shipment.commodity}</div>
          <div style={{ fontSize: 13, color: '#6B7280', marginTop: 2 }}>
            {shipment.source_name} → {shipment.destination_name}
          </div>
        </div>

        {/* Details grid */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px', marginBottom: 20, fontSize: 13 }}>
          {[
            ['Quantity', `${shipment.quantity} ${shipment.unit}`],
            ['Vehicle', shipment.vehicle_id],
            ['District', shipment.district],
            ['ICDS Project', shipment.icds_project],
            ['Sector', shipment.sector],
            ['Anganwadi ID', shipment.anganwadi_id],
            ['Dispatch Time', shipment.dispatch_time ? new Date(shipment.dispatch_time).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'],
            ['Expected Delivery', shipment.expected_delivery ? new Date(shipment.expected_delivery).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'],
            ['Actual Delivery', shipment.actual_delivery ? new Date(shipment.actual_delivery).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'],
            ['Current Stage', shipment.current_stage],
          ].map(([label, value]) => (
            <div key={label}>
              <div style={{ color: '#9CA3AF', fontSize: 11, fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</div>
              <div style={{ color: '#111827', fontWeight: 600 }}>{value || '—'}</div>
            </div>
          ))}
        </div>

        {/* AI Risk: only for dispatches still on the way; overdue ones show how late they are */}
        {shipment.status === 'Delayed' && (
          <div style={{ background: '#FEF2F2', borderRadius: 10, padding: '12px 16px', marginBottom: 20 }}>
            <div style={{ fontSize: 11, color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>Delivery overdue</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: '#DC2626' }}>{lateText(shipment.hours_late)}</div>
            <div style={{ fontSize: 12, color: '#6B7280' }}>No receipt recorded at the AWC after the 72-hour delivery window.</div>
          </div>
        )}
        {shipment.status === 'On Time' && <div style={{
          background: '#F9FAFB', borderRadius: 10, padding: '12px 16px', marginBottom: 20,
          display: 'flex', alignItems: 'center', gap: 14
        }}>
          <div>
            <div style={{ fontSize: 11, color: '#6B7280', fontWeight: 600, textTransform: 'uppercase', letterSpacing: 0.5 }}>
              AI Delay Risk
            </div>
            <div style={{ fontSize: 22, fontWeight: 800, color: RISK_COLOR(shipment.delay_risk) }}>
              {(shipment.delay_risk * 100).toFixed(0)}%
            </div>
          </div>
          <div>
            <span style={{
              fontSize: 12, fontWeight: 700, padding: '4px 12px', borderRadius: 20,
              background: RISK_COLOR(shipment.delay_risk) + '20', color: RISK_COLOR(shipment.delay_risk)
            }}>
              {shipment.delay_risk_level} Risk
            </span>
          </div>
          <RiskIndicator score={shipment.delay_risk} />
        </div>}

        {/* Journey Timeline */}
        <div>
          <div style={{ fontWeight: 700, fontSize: 14, color: '#374151', marginBottom: 12 }}>Journey Timeline</div>
          {shipment.journey.map((step, i) => {
            const lineColor = step.done ? '#16A34A' : step.delayed ? '#DC2626' : step.active ? '#F5A800' : '#E5E7EB'
            const dotColor = step.done ? '#16A34A' : step.delayed ? '#DC2626' : step.active ? '#F5A800' : '#D1D5DB'
            return (
              <div key={i} style={{ display: 'flex', gap: 12, marginBottom: 4 }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: 20 }}>
                  <div style={{
                    width: 14, height: 14, borderRadius: '50%', background: dotColor,
                    flexShrink: 0, border: '2px solid white',
                    boxShadow: `0 0 0 2px ${dotColor}`,
                    marginTop: 2
                  }} />
                  {i < shipment.journey.length - 1 && (
                    <div style={{ width: 2, flex: 1, background: lineColor, minHeight: 20, margin: '4px 0' }} />
                  )}
                </div>
                <div style={{ paddingBottom: 12 }}>
                  <div style={{ fontSize: 13, fontWeight: step.done || step.active ? 700 : 500, color: step.done || step.active ? '#111827' : '#9CA3AF' }}>
                    {step.event}
                  </div>
                  {step.time && (
                    <div style={{ fontSize: 11, color: '#9CA3AF', marginTop: 2 }}>
                      {new Date(step.time).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Real AWCs Marker Cluster Component
// ---------------------------------------------------------------------------
function RealAwcClusterLayer({ geojson }) {
  const map = useMap()

  useEffect(() => {
    if (!map || !geojson || !geojson.features) return

    const clusterGroup = L.markerClusterGroup({
      chunkedLoading: true,
      maxClusterRadius: 45,
      spiderfyOnMaxZoom: true,
      showCoverageOnHover: false,
    })

    const bounds = []

    geojson.features.forEach(f => {
      const coords = f.geometry?.coordinates
      if (!coords || coords.length < 2) return
      const [lon, lat] = coords
      bounds.push([lat, lon])
      const p = f.properties || {}

      let markerColor = '#16A34A'
      if (p.delivery_status) {
        if (p.delivery_status === 'DELIVERED') markerColor = '#16A34A'
        else if (p.delivery_status === 'UNCONFIRMED') markerColor = '#2563EB'
        else if (p.delivery_status === 'RECEIPT_ZERO_QTY') markerColor = '#7F1D1D'
        else if (p.delivery_status === 'SHORT_RECEIPT') markerColor = '#DC2626'
        else if (p.delivery_status === 'NO_INDENT') markerColor = '#6B7280'
      } else {
        if (p.geo_confidence === 'high') markerColor = '#16A34A'
        else if (p.geo_confidence === 'medium') markerColor = '#F59E0B'
        else if (p.geo_confidence === 'low') markerColor = '#DC2626'
      }

      const icon = L.divIcon({
        className: 'custom-awc-pin',
        html: `<div style="background-color:${markerColor}; width:12px; height:12px; border-radius:50%; border:2px solid white; box-shadow:0 0 4px rgba(0,0,0,0.5);"></div>`,
        iconSize: [14, 14],
        iconAnchor: [7, 7],
      })

      const marker = L.marker([lat, lon], { icon })

      const popupHtml = `
        <div style="font-family: sans-serif; font-size: 12px; min-width: 220px; line-height: 1.4;">
          <div style="font-weight: 700; font-size: 13px; color: #0F172A; margin-bottom: 2px;">
            ${p.awc_name || 'Anganwadi Center'}
          </div>
          <div style="color: #0369A1; font-family: monospace; font-size: 11px; margin-bottom: 6px;">
            AWC ID: ${p.awc_id}
          </div>
          <div style="border-top: 1px solid #E2E8F0; padding-top: 6px; margin-bottom: 6px;">
            <div><strong>District:</strong> ${p.district || '—'}</div>
            <div><strong>Project:</strong> ${p.project || '—'}</div>
            ${p.sector ? `<div><strong>Sector:</strong> ${p.sector}</div>` : ''}
            ${p.total_beneficiaries != null ? `<div><strong>Total Beneficiaries:</strong> ${p.total_beneficiaries.toLocaleString()}</div>` : ''}
          </div>
          <div style="border-top: 1px solid #E2E8F0; padding-top: 6px; font-size: 11px;">
            ${p.electricity != null ? `
            <div><strong>Electricity:</strong> ${p.electricity === 'YES' ? '⚡ Yes' : '✗ No'}</div>
            <div><strong>Drinking Water:</strong> ${p.drinking_water === 'YES' ? '💧 Yes' : '✗ No'}</div>
            <div><strong>Toilet:</strong> ${p.toilet === 'YES' ? '🚻 Yes' : '✗ No'}</div>
            <div><strong>Building:</strong> ${p.build_type || '—'}</div>` : ''}
            ${p.delivery_status ? `
              <div style="margin-top:6px; padding: 4px 6px; border-radius: 4px; background: #F1F5F9; font-weight:700; color:${markerColor};">
                BS Kit Delivery Status: ${p.delivery_status}
              </div>
            ` : `
              <div style="margin-top:4px; color:#64748B;">Geo Confidence: <strong>${p.geo_confidence}</strong></div>
            `}
          </div>
        </div>
      `
      marker.bindPopup(popupHtml)
      clusterGroup.addLayer(marker)
    })

    map.addLayer(clusterGroup)

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 })
    }

    return () => {
      map.removeLayer(clusterGroup)
    }
  }, [map, geojson])

  return null
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------
const ICDS_COMMODITIES = TRACKED_COMMODITIES
const ICDS_STATUSES    = ['On Time', 'Delayed', 'Delivered']

export default function LiveTracking() {
  // --- Tab state ---
  const [activeTab, setActiveTab] = useState('icds')

  // --- Hierarchy state from backend ---
  const [hierarchy, setHierarchy] = useState(null)
  useEffect(() => {
    api.getIcdsHierarchy().then(setHierarchy).catch(() => {})
  }, [])

  // --- ICDS Shipments state ---
  const [shipments, setShipments] = useState([])
  const [kpis, setKpis] = useState(null)
  const [icdsLoading, setIcdsLoading] = useState(true)
  const [selectedShipment, setSelectedShipment] = useState(null)
  const [filters, setFilters] = useState({
    commodity: '',
    status: '',
    district: '',
    icds_project: '',
    sector: '',
    anganwadi_id: ''
  })
  const [expandedRows, setExpandedRows] = useState({})

  // --- Live feed state (existing) ---
  const [feed, setFeed] = useState([])
  const [feedLoading, setFeedLoading] = useState(true)
  const [lastRefresh, setLastRefresh] = useState(null)
  const [autoRefresh, setAutoRefresh] = useState(true)

  // --- Real AWCs map layer state ---
  const [realDistrict, setRealDistrict] = useState('Srikakulam')
  const [realProject, setRealProject] = useState('')
  const [realBlock, setRealBlock] = useState('')
  const [realDistrictsList, setRealDistrictsList] = useState([])
  const [realProjectsList, setRealProjectsList] = useState([])
  const [realBlocksList, setRealBlocksList] = useState([])
  const [realGeojson, setRealGeojson] = useState(null)
  const [geoLoading, setGeoLoading] = useState(false)

  // Fetch real districts on mount
  useEffect(() => {
    api.getRealHierarchy({ level: 'district' })
      .then(res => setRealDistrictsList(res.items || []))
      .catch(() => {})
  }, [])

  // Fetch real projects when realDistrict changes
  useEffect(() => {
    if (!realDistrict) {
      setRealProjectsList([])
      setRealProject('')
      return
    }
    api.getRealHierarchy({ level: 'project', parent: realDistrict })
      .then(res => setRealProjectsList(res.items || []))
      .catch(() => setRealProjectsList([]))
  }, [realDistrict])

  // Fetch real blocks when realProject changes
  useEffect(() => {
    if (!realProject && !realDistrict) {
      setRealBlocksList([])
      setRealBlock('')
      return
    }
    api.getRealHierarchy({ level: 'block', parent: realProject || realDistrict })
      .then(res => setRealBlocksList(res.items || []))
      .catch(() => setRealBlocksList([]))
  }, [realDistrict, realProject])

  // Fetch real geojson when activeTab is real_awc or filters change
  const fetchRealGeojson = useCallback(async () => {
    if (!realDistrict && !realProject && !realBlock) return
    setGeoLoading(true)
    try {
      const data = await api.getRealAwcGeojson({
        district: realDistrict,
        project: realProject,
        block: realBlock,
        limit: 5000
      })
      setRealGeojson(data)
    } catch (err) {
      console.error('Failed to load real AWC geojson:', err)
      setRealGeojson(null)
    } finally {
      setGeoLoading(false)
    }
  }, [realDistrict, realProject, realBlock])

  useEffect(() => {
    if (activeTab === 'real_awc') {
      fetchRealGeojson()
    }
  }, [activeTab, fetchRealGeojson])

  // Derive cascading options from single source hierarchy
  const districts = hierarchy?.districts || []
  const currentDistrictObj = districts.find(d => d.name.toLowerCase() === (filters.district || '').toLowerCase())
  const projects = currentDistrictObj?.projects || []
  const currentProjectObj = projects.find(p => p.name.toLowerCase() === (filters.icds_project || '').toLowerCase())
  const sectors = currentProjectObj?.sectors || []
  const currentSectorObj = sectors.find(s => s.name.toLowerCase() === (filters.sector || '').toLowerCase())
  const awcs = currentSectorObj?.awcs || []

  // --- Fetch ICDS shipments ---
  const fetchIcds = useCallback(async () => {
    setIcdsLoading(true)
    try {
      const params = {}
      if (filters.commodity) params.commodity = filters.commodity
      if (filters.status)    params.status    = filters.status
      if (filters.district)  params.district  = filters.district
      if (filters.icds_project) params.icds_project = filters.icds_project
      if (filters.sector)    params.sector    = filters.sector
      if (filters.anganwadi_id) params.anganwadi_id = filters.anganwadi_id
      const data = await api.getIcdsShipments(params)
      setShipments(data.shipments || [])
      setKpis(data.kpis || null)
    } catch {
      setShipments([])
    } finally {
      setIcdsLoading(false)
    }
  }, [filters])

  useEffect(() => { fetchIcds() }, [fetchIcds])

  // --- Fetch live feed ---
  const fetchFeed = useCallback(async () => {
    setFeedLoading(true)
    try {
      const data = await api.getLiveFeed()
      setFeed(data.deliveries || [])
      setLastRefresh(new Date().toLocaleTimeString())
    } catch {
      setFeed([])
    } finally {
      setFeedLoading(false)
    }
  }, [])

  useEffect(() => { fetchFeed() }, [fetchFeed])
  useEffect(() => {
    if (!autoRefresh) return
    const iv = setInterval(fetchFeed, 15000)
    return () => clearInterval(iv)
  }, [autoRefresh, fetchFeed])

  const critical  = feed.filter(d => d.risk_level === 'Critical').length
  const high      = feed.filter(d => d.risk_level === 'High').length
  const delivered = feed.filter(d => d.status === 'Delivered').length

  // Cascading resets
  const handleDistrictChange = (dName) => {
    setFilters(prev => ({
      ...prev,
      district: dName,
      icds_project: '',
      sector: '',
      anganwadi_id: ''
    }))
  }

  const handleProjectChange = (pName) => {
    setFilters(prev => ({
      ...prev,
      icds_project: pName,
      sector: '',
      anganwadi_id: ''
    }))
  }

  const handleSectorChange = (sName) => {
    setFilters(prev => ({
      ...prev,
      sector: sName,
      anganwadi_id: ''
    }))
  }

  const toggleExpand = (id) => setExpandedRows(prev => ({ ...prev, [id]: !prev[id] }))

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  return (
    <div>
      <PageHeader
        title="Live Tracking"
        subtitle="ICDS supply movement tracking and live delivery feed for Andhra Pradesh"
        tag="LIVE TRACKING"
      />

      {/* Tab navigation */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 24, borderBottom: '2px solid #E5E7EB', paddingBottom: 0 }}>
        {[
          { key: 'icds', label: '📦 ICDS Supply Movement' },
          { key: 'real_awc', label: '🗺️ AWCs Map Layer' },
          { key: 'feed', label: '🚛 Live Delivery Feed' },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            style={{
              background: 'none', border: 'none', cursor: 'pointer',
              padding: '10px 20px', fontSize: 14, fontWeight: 700,
              color: activeTab === t.key ? '#0284C7' : '#6B7280',
              borderBottom: activeTab === t.key ? '2px solid #0284C7' : '2px solid transparent',
              marginBottom: -2, borderRadius: '6px 6px 0 0',
              transition: 'color 0.15s'
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* =========================================================== */}
      {/* ICDS SUPPLY MOVEMENT TAB                                      */}
      {/* =========================================================== */}
      {activeTab === 'icds' && (
        <>
          {/* KPI Cards */}
          <div className="kpi-grid" style={{ marginBottom: 20 }}>
            {[
              { label: 'Active Shipments', value: kpis?.active_shipments != null ? Number(kpis.active_shipments).toLocaleString('en-IN') : '—', sub: 'On the way or overdue', cls: 'yellow' },
              { label: 'On Time',          value: kpis?.on_time != null ? Number(kpis.on_time).toLocaleString('en-IN') : '—', sub: 'Meeting schedule',       cls: 'success' },
              { label: 'Delayed',          value: kpis?.delayed != null ? Number(kpis.delayed).toLocaleString('en-IN') : '—', sub: 'Needs attention',         cls: 'critical' },
              { label: 'Delivered',        value: kpis?.delivered != null ? Number(kpis.delivered).toLocaleString('en-IN') : '—', sub: 'Delivered, all months',    cls: 'primary' },
              { label: 'High Delay Risk',  value: kpis?.high_delay_risk != null ? Number(kpis.high_delay_risk).toLocaleString('en-IN') : '—', sub: 'On the way, likely to be late (AI)',    cls: 'warning' },
            ].map(c => (
              <div key={c.label} className={`kpi-card ${c.cls}`}>
                <div className="kpi-label">{c.label}</div>
                <div className="kpi-value">{c.value}</div>
                <div className="kpi-sub">{c.sub}</div>
              </div>
            ))}
          </div>

          {/* Filters Bar with 5-level Cascading Administrative Hierarchy */}
          <div className="card" style={{ marginBottom: 16, padding: '14px 20px' }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: '#374151', flexShrink: 0 }}>Filter:</span>
              
              {/* Commodity */}
              <select
                value={filters.commodity}
                onChange={e => setFilters(prev => ({ ...prev, commodity: e.target.value }))}
                className="form-select"
                style={{ minWidth: 140 }}
              >
                <option value="">Eggs and BS kits</option>
                {ICDS_COMMODITIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>

              {/* Status */}
              <select
                value={filters.status}
                onChange={e => setFilters(prev => ({ ...prev, status: e.target.value }))}
                className="form-select"
                style={{ minWidth: 120 }}
              >
                <option value="">All Statuses</option>
                {ICDS_STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>

              {/* District */}
              <select
                value={filters.district}
                onChange={e => handleDistrictChange(e.target.value)}
                className="form-select"
                style={{ minWidth: 140 }}
              >
                <option value="">All Districts</option>
                {districts.map(d => <option key={d.name} value={d.name}>{d.name}</option>)}
              </select>

              {/* ICDS Project */}
              <select
                value={filters.icds_project}
                onChange={e => handleProjectChange(e.target.value)}
                className="form-select"
                style={{ minWidth: 140 }}
                disabled={!filters.district}
              >
                <option value="">All ICDS Projects</option>
                {projects.map(p => <option key={p.name} value={p.name}>{p.name}</option>)}
              </select>

              {/* Sector */}
              <select
                value={filters.sector}
                onChange={e => handleSectorChange(e.target.value)}
                className="form-select"
                style={{ minWidth: 130 }}
                disabled={!filters.icds_project}
              >
                <option value="">All Sectors</option>
                {sectors.map(sec => <option key={sec.name} value={sec.name}>{sec.name}</option>)}
              </select>

              {/* Anganwadi Centre */}
              <select
                value={filters.anganwadi_id}
                onChange={e => setFilters(prev => ({ ...prev, anganwadi_id: e.target.value }))}
                className="form-select"
                style={{ minWidth: 150 }}
                disabled={!filters.sector}
              >
                <option value="">All AWCs</option>
                {awcs.map(a => <option key={a.id} value={a.id}>{a.name} ({a.id})</option>)}
              </select>

              {/* Clear */}
              {(filters.commodity || filters.status || filters.district || filters.icds_project || filters.sector || filters.anganwadi_id) && (
                <button
                  onClick={() => setFilters({ commodity: '', status: '', district: '', icds_project: '', sector: '', anganwadi_id: '' })}
                  className="btn btn-outline"
                  style={{ padding: '6px 12px', fontSize: 12 }}
                >
                  Clear Filters
                </button>
              )}

              {/* Refresh */}
              <button className="btn btn-outline" onClick={fetchIcds} disabled={icdsLoading}
                style={{ padding: '6px 12px', marginLeft: 'auto' }}>
                <RefreshCw size={13} className={icdsLoading ? 'spin' : ''} /> Refresh
              </button>
            </div>
          </div>

          {/* Department movement notice */}
          <div style={{ marginBottom: 14, padding: '8px 14px', background: '#F8FAFC', border: '1px solid #E2E8F0', borderRadius: 8, fontSize: 12, color: '#475569' }}>
            <strong>NOTICE</strong> — Egg and BS-kit dispatches from supplier stock points to Anganwadi Centres, with status worked out from the dispatch and receipt dates in the department's records (a delivery counts as late after 72 hours). There is no vehicle GPS yet.
          </div>

          {/* Shipments table */}
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">ICDS Supply Movement Shipments</div>
                <div className="card-subtitle">{shipments.length} shipment{shipments.length !== 1 ? 's' : ''} shown</div>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Shipment ID</th>
                    <th>Commodity</th>
                    <th>Route</th>
                    <th>Stage Progress</th>
                    <th>Status</th>
                    <th>Delay Risk / Lateness</th>
                    <th>District</th>
                    <th>Qty</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {icdsLoading && shipments.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: 40 }}>
                        <span className="loading-spinner" style={{ width: 24, height: 24, display: 'inline-block' }} />
                      </td>
                    </tr>
                  ) : shipments.length === 0 ? (
                    <tr>
                      <td colSpan={9} style={{ textAlign: 'center', padding: 40, color: '#9CA3AF' }}>
                        No shipments match the selected filters.
                      </td>
                    </tr>
                  ) : shipments.map((s) => {
                    const sc = STAGE_STATUS_COLOR[s.status] || STAGE_STATUS_COLOR['On Time']
                    const expanded = expandedRows[s.shipment_id]
                    return (
                      <Fragment key={s.shipment_id}>
                        <tr style={{ cursor: 'pointer' }} onClick={() => toggleExpand(s.shipment_id)}>
                          <td style={{ fontFamily: 'monospace', fontSize: 12, fontWeight: 700 }}>{s.shipment_id}</td>
                          <td style={{ fontWeight: 600 }}>{s.commodity}</td>
                          <td style={{ fontSize: 12, color: '#6B7280', maxWidth: 140 }}>
                            <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {s.source_name}
                            </div>
                            <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              → {s.destination_name}
                            </div>
                          </td>
                          <td style={{ minWidth: 160 }}>
                            <StageProgress journey={s.journey} />
                            <div style={{ fontSize: 10, color: '#9CA3AF', marginTop: 3 }}>{s.current_stage}</div>
                          </td>
                          <td>
                            <span style={{
                              display: 'inline-block', fontSize: 11, fontWeight: 700,
                              padding: '3px 10px', borderRadius: 20,
                              background: sc.bg, color: sc.text
                            }}>
                              <span style={{ width: 6, height: 6, borderRadius: '50%', background: sc.dot, display: 'inline-block', marginRight: 5, verticalAlign: 'middle' }} />
                              {s.status}
                            </span>
                          </td>
                          <td>
                            {s.status === 'Delayed' ? (
                              <span style={{ fontSize: 11, fontWeight: 700, color: '#DC2626' }}>{lateText(s.hours_late)}</span>
                            ) : s.status === 'Delivered' ? (
                              <span style={{ fontSize: 11, color: '#6B7280' }}>Delivered</span>
                            ) : (<>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <div style={{ width: 64, height: 5, background: '#E5E7EB', borderRadius: 3, overflow: 'hidden' }}>
                                <div style={{ width: `${s.delay_risk * 100}%`, height: '100%', background: RISK_COLOR(s.delay_risk), borderRadius: 3 }} />
                              </div>
                              <span style={{ fontSize: 11, fontWeight: 700, color: RISK_COLOR(s.delay_risk) }}>
                                {(s.delay_risk * 100).toFixed(0)}%
                              </span>
                            </div>
                            <div style={{ fontSize: 10, color: RISK_COLOR(s.delay_risk), marginTop: 2 }}>{s.delay_risk_level}</div>
                            </>)}
                          </td>
                          <td>{s.district}</td>
                          <td style={{ fontSize: 12 }}>{s.quantity} {s.unit}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                              <button
                                onClick={e => { e.stopPropagation(); setSelectedShipment(s) }}
                                className="btn btn-outline"
                                style={{ padding: '4px 10px', fontSize: 11 }}
                              >
                                Detail
                              </button>
                              <span style={{ color: '#9CA3AF' }}>
                                {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              </span>
                            </div>
                          </td>
                        </tr>
                        {expanded && (
                          <tr style={{ background: '#F9FAFB' }}>
                            <td colSpan={9} style={{ padding: '12px 24px' }}>
                              <div style={{ display: 'flex', gap: 32, flexWrap: 'wrap', fontSize: 13 }}>
                                <div>
                                  <div style={{ fontWeight: 700, color: '#374151', marginBottom: 4 }}>Journey</div>
                                  {s.journey.map((step, ji) => (
                                    <div key={ji} style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginBottom: 4 }}>
                                      <div style={{
                                        width: 8, height: 8, borderRadius: '50%', marginTop: 4, flexShrink: 0,
                                        background: step.done ? '#16A34A' : step.delayed ? '#DC2626' : step.active ? '#F5A800' : '#D1D5DB'
                                      }} />
                                      <div>
                                        <span style={{ fontWeight: step.done || step.active ? 600 : 400, color: step.done || step.active ? '#111827' : '#9CA3AF' }}>
                                          {step.event}
                                        </span>
                                        {step.time && (
                                          <span style={{ color: '#9CA3AF', marginLeft: 8 }}>
                                            {new Date(step.time).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                                <div>
                                  <div style={{ fontWeight: 700, color: '#374151', marginBottom: 4 }}>Details</div>
                                  <div style={{ color: '#6B7280' }}>Vehicle: <strong>{s.vehicle_id}</strong></div>
                                  <div style={{ color: '#6B7280' }}>ICDS Project: <strong>{s.icds_project}</strong></div>
                                  <div style={{ color: '#6B7280' }}>Sector: <strong>{s.sector}</strong></div>
                                  <div style={{ color: '#6B7280' }}>AWC ID: <strong>{s.anganwadi_id}</strong></div>
                                  {s.expected_delivery && (
                                    <div style={{ color: '#6B7280' }}>
                                      Expected: <strong>{new Date(s.expected_delivery).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</strong>
                                    </div>
                                  )}
                                  {s.actual_delivery && (
                                    <div style={{ color: '#065F46' }}>
                                      Delivered: <strong>{new Date(s.actual_delivery).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</strong>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Offline banner */}
          <div style={{ marginTop: 20, padding: '14px 20px', background: '#FFF3CC', border: '1px solid #F5A800', borderRadius: 10, fontSize: 13 }}>
            <span style={{ fontWeight: 700, color: '#92400E' }}>Offline-First Support:</span>
            <span style={{ color: '#78350F', marginLeft: 8 }}>
              Anganwadi workers can capture delivery records offline via the lightweight sync module.
              Data auto-syncs to the platform when connectivity is restored. ICDS-CAS integration enabled.
            </span>
          </div>

          {/* Shipment detail modal */}
          {selectedShipment && (
            <ShipmentModal shipment={selectedShipment} onClose={() => setSelectedShipment(null)} />
          )}
        </>
      )}

      {/* =========================================================== */}
      {/* REAL AWCS MAP LAYER TAB                                     */}
      {/* =========================================================== */}
      {activeTab === 'real_awc' && (
        <div className="card" style={{ padding: 18, border: '2px solid #0284C7', borderRadius: 12, marginBottom: 20 }}>
          {/* Controls Bar */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: '#0369A1' }}>Select Territory:</span>
              <select
                value={realDistrict}
                onChange={e => {
                  setRealDistrict(e.target.value)
                  setRealProject('')
                  setRealBlock('')
                }}
                className="form-select"
                style={{ minWidth: 160 }}
              >
                <option value="">Choose District (Required)</option>
                {realDistrictsList.map(d => <option key={d} value={d}>{d}</option>)}
              </select>

              <select
                value={realProject}
                onChange={e => {
                  setRealProject(e.target.value)
                  setRealBlock('')
                }}
                className="form-select"
                style={{ minWidth: 160 }}
                disabled={!realDistrict}
              >
                <option value="">All Projects</option>
                {realProjectsList.map(p => <option key={p} value={p}>{p}</option>)}
              </select>

              <select
                value={realBlock}
                onChange={e => setRealBlock(e.target.value)}
                className="form-select"
                style={{ minWidth: 160 }}
                disabled={!realProject && !realDistrict}
              >
                <option value="">All Mandals / Blocks</option>
                {realBlocksList.map(b => <option key={b} value={b}>{b}</option>)}
              </select>

              {geoLoading && (
                <span style={{ fontSize: 12, color: '#0284C7', display: 'flex', alignItems: 'center', gap: 4 }}>
                  <RefreshCw size={12} className="spin" /> Loading geospatial points...
                </span>
              )}
            </div>

            <div style={{ fontSize: 12, color: '#64748B', fontWeight: 600 }}>
              {realGeojson ? `${realGeojson.total?.toLocaleString()} Centers Plotted` : 'Select a district'}
            </div>
          </div>

          {/* Map Container */}
          <div style={{ height: 540, width: '100%', borderRadius: 10, overflow: 'hidden', position: 'relative' }}>
            <MapContainer
              center={[16.5, 80.6]}
              zoom={7}
              style={{ height: '100%', width: '100%' }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {realGeojson && <RealAwcClusterLayer geojson={realGeojson} />}
            </MapContainer>
          </div>

          {/* Map Legend */}
          <div style={{
            marginTop: 14,
            padding: '12px 16px',
            background: '#F8FAFC',
            borderRadius: 8,
            border: '1px solid #E2E8F0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
            fontSize: 12
          }}>
            <div>
              <strong style={{ color: '#0F172A', marginRight: 8 }}>Geo Confidence Legend:</strong>
              <span style={{ marginRight: 12 }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#16A34A', marginRight: 4 }}></span>High (Agreement &le;1km)</span>
              <span style={{ marginRight: 12 }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#F59E0B', marginRight: 4 }}></span>Medium (1-5km)</span>
              <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#DC2626', marginRight: 4 }}></span>Low (&gt;5km)</span>
            </div>
            <div>
              <strong style={{ color: '#0F172A', marginRight: 8 }}>{DEMO_MODE ? "Srikakulam Delivery Status:" : "Srikakulam Sample Delivery Status:"}</strong>
              <span style={{ marginRight: 10 }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#16A34A', marginRight: 4 }}></span>Delivered</span>
              <span style={{ marginRight: 10 }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#2563EB', marginRight: 4 }}></span>Unconfirmed</span>
              <span style={{ marginRight: 10 }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#7F1D1D', marginRight: 4 }}></span>Zero Qty Anomaly</span>
              <span style={{ marginRight: 10 }}><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#EA580C', marginRight: 4 }}></span>Short Receipt</span>
              <span><span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#6B7280', marginRight: 4 }}></span>No Indent</span>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================== */}
      {/* LIVE DELIVERY FEED TAB (existing, unchanged)                  */}
      {/* =========================================================== */}
      {activeTab === 'feed' && (
        <>
          <div className="kpi-grid" style={{ marginBottom: 20 }}>
            <div className="kpi-card critical">
              <div className="kpi-label">Critical Risk Deliveries</div>
              <div className="kpi-value">{critical}</div>
              <div className="kpi-sub">Requires immediate action</div>
            </div>
            <div className="kpi-card warning">
              <div className="kpi-label">High Risk Deliveries</div>
              <div className="kpi-value">{high}</div>
              <div className="kpi-sub">Monitor closely</div>
            </div>
            <div className="kpi-card success">
              <div className="kpi-label">Delivered</div>
              <div className="kpi-value">{delivered}</div>
              <div className="kpi-sub">In this feed window</div>
            </div>
            <div className="kpi-card yellow">
              <div className="kpi-label">Total Active Deliveries</div>
              <div className="kpi-value">{feed.length}</div>
              <div className="kpi-sub">Auto-refreshes every 15s</div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-title">Live Delivery Feed</div>
                <div className="card-subtitle">
                  {lastRefresh ? `Last updated: ${lastRefresh}` : 'Loading feed...'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#6B7280', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={autoRefresh}
                    onChange={e => setAutoRefresh(e.target.checked)}
                    style={{ accentColor: '#F5A800' }}
                  />
                  Auto-refresh
                </label>
                <button className="btn btn-outline" onClick={fetchFeed} disabled={feedLoading} style={{ padding: '6px 12px' }}>
                  <RefreshCw size={13} className={feedLoading ? 'spin' : ''} />
                  Refresh
                </button>
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Delivery ID</th>
                    <th>District</th>
                    <th>Supply Type</th>
                    <th>Status</th>
                    <th>Delay Risk</th>
                    <th>Risk Level</th>
                    <th>Beneficiaries</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {feedLoading && feed.length === 0 ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: 40 }}>
                        <span className="loading-spinner" style={{ width: 24, height: 24, display: 'inline-block' }} />
                      </td>
                    </tr>
                  ) : feed.map((row, i) => (
                    <tr key={i}>
                      <td style={{ fontWeight: 600, fontFamily: 'monospace', fontSize: 12 }}>{row.id}</td>
                      <td>{row.district}</td>
                      <td>{formatSupplyType(row.supply_type)}</td>
                      <td>
                        <span style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4,
                          fontSize: 11, fontWeight: 600, padding: '2px 8px', borderRadius: 10,
                          background: (STATUS_COLOR[row.status] || '#374151') + '20',
                          color: STATUS_COLOR[row.status] || '#374151'
                        }}>
                          <span style={{ width: 5, height: 5, borderRadius: '50%', background: STATUS_COLOR[row.status], flexShrink: 0 }} />
                          {row.status?.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td><RiskIndicator score={row.risk_score} /></td>
                      <td>
                        <span className={`badge badge-${row.risk_level?.toLowerCase()}`}>
                          {row.risk_level}
                        </span>
                      </td>
                      <td>{row.beneficiaries ? row.beneficiaries.toLocaleString() : '—'}</td>
                      <td style={{ color: '#9CA3AF', fontSize: 11 }}>
                        {row.timestamp ? new Date(row.timestamp).toLocaleTimeString() : '--'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div style={{ marginTop: 20, padding: '14px 20px', background: '#FFF3CC', border: '1px solid #F5A800', borderRadius: 10, fontSize: 13 }}>
            <span style={{ fontWeight: 700, color: '#92400E' }}>Offline-First Support:</span>
            <span style={{ color: '#78350F', marginLeft: 8 }}>
              Anganwadi workers can capture delivery records offline via the lightweight sync module.
              Data auto-syncs to the platform when connectivity is restored. ICDS-CAS integration enabled.
            </span>
          </div>
        </>
      )}
    </div>
  )
}
