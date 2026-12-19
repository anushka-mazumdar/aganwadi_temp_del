import { useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard, Truck, Map, Package, MessageSquare,
  Radio, ChevronRight, Users, ShieldAlert, Link2, TrendingUp, Zap, Building2, PhoneCall, HeartPulse, BadgeIndianRupee, Mountain, Refrigerator, MapPinCheck, Newspaper, Database, FlaskConical, Smartphone, ExternalLink,
  Activity, BrainCircuit, LogIn, LogOut, ShieldCheck, UserCog, ClipboardList
} from 'lucide-react'
import { api } from '../services/api'
import { useOfficial, logoutOfficial } from '../services/official'
import DataBanner from './DataBanner'

const SECTIONS = [
  // The PoC scope in the department's requirement: tracking, delay prediction, alerts, 5-level dashboards.
  { label: 'Supply chain', items: [
    { path: '/supply', label: 'Supply Status (5 levels)', icon: Activity },
    { path: '/tracking', label: 'Live Tracking', icon: Radio },
    { path: '/predict', label: 'Delay Prediction (AI)', icon: BrainCircuit },
    { path: '/alerts', label: 'Alert Center', icon: ShieldAlert },
    { path: '/distribution', label: 'Beneficiary Distribution', icon: Users },
    { path: '/integration', label: 'Civil Supplies & POSHAN', icon: Link2 },
  ] },
  { label: 'Monitor', items: [
    { path: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { path: '/weekly-brief', label: 'Weekly Brief', icon: Newspaper },
    { path: '/pilot', label: 'Pilot Centres', icon: FlaskConical },
  ] },
  { label: 'Act', items: [
    { path: '/receipts', label: 'Receipt Confirmation', icon: PhoneCall },
    { path: '/pay-on-proof', label: 'Pay-on-Proof', icon: BadgeIndianRupee },
    { path: '/impact', label: 'Nutrition Impact', icon: HeartPulse },
    { path: '/reachability', label: 'Hard-to-Reach & Monsoon', icon: Mountain },
    { path: '/storage-fit', label: 'Storage Fit', icon: Refrigerator },
    { path: '/location-check', label: 'Location Check', icon: MapPinCheck },
  ] },
  { label: 'Data & pilot', items: [
    { path: '/login', label: 'Official Login', icon: UserCog },
    { path: '/awc-directory', label: 'AWC Directory', icon: Building2 },
    { path: '/data', label: 'Data Manager', icon: Database },
    { path: '/data-request', label: 'Data Request', icon: ClipboardList },
  ] },
]

// Planning pages.
const SAMPLE_SECTION = { label: 'Planning', items: [
  { path: '/forecast', label: 'Demand Forecast', icon: TrendingUp },
  { path: '/optimization', label: 'Supply Optimization', icon: Zap },
  { path: '/routes', label: 'Route Optimiser', icon: Map },
  { path: '/inventory', label: 'Inventory & Demand', icon: Package },
  { path: '/suppliers', label: 'Supplier Risk Mgmt', icon: Truck },
  { path: '/grievances', label: 'Grievance Analyser', icon: MessageSquare },
] }

const FIELD_APPS = [
  { href: '/aww', label: 'Worker app (Telugu)', icon: Smartphone },
  { href: '/driver', label: 'Driver handshake', icon: Truck },
  { href: '/family', label: 'Family call (IVR preview)', icon: PhoneCall },
]

export default function Layout({ children }) {
  const location = useLocation()
  const navigate = useNavigate()
  const sections = [...SECTIONS, SAMPLE_SECTION]
  const official = useOfficial()

  return (
    <div className="app-layout">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="brand-logo-row">
            <img src="/logo11.png" alt="YellowSense" className="brand-logo" />
            <div className="brand-content">
              <div className="brand-name">YellowSense</div>
              <div className="brand-sub">Technologies</div>
            </div>
          </div>
          <div className="brand-badge">LastMile AI v2.0</div>
        </div>

        {sections.map(section => (
          <div key={section.label}>
            <div className="sidebar-section-label">{section.label}</div>
            <nav className="sidebar-nav">
              {section.items.map(({ path, label, icon: Icon }) => (
                <button
                  key={path}
                  className={`nav-item ${location.pathname === path ? 'active' : ''}`}
                  onClick={() => navigate(path)}
                >
                  <Icon className="nav-icon" size={16} />
                  {label}
                </button>
              ))}
            </nav>
          </div>
        ))}

        <div className="sidebar-section-label">Field apps (phone)</div>
        <nav className="sidebar-nav">
          {FIELD_APPS.map(({ href, label, icon: Icon }) => (
            <a key={href} href={href} target="_blank" rel="noreferrer" className="nav-item">
              <Icon className="nav-icon" size={16} />
              {label}
              <ExternalLink size={11} style={{ marginLeft: 'auto', opacity: 0.6 }} />
            </a>
          ))}
        </nav>

        <div className="sidebar-section-label">System</div>
        <nav className="sidebar-nav">
          <a href={api.docsUrl} target="_blank" rel="noreferrer" className="nav-item">
            <ChevronRight className="nav-icon" size={16} />
            API Reference
          </a>
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-footer-text">
            <span>WD&amp;CW Department</span><br />
            Andhra Pradesh<br />
            <span style={{ color: '#0284C7', fontWeight: 600 }}>Statewide Anganwadi network</span>
          </div>
        </div>
      </aside>

      <main className="main-content">
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 10 }}>
          {official ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12, background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: 20, padding: '4px 6px 4px 12px' }}>
              <ShieldCheck size={14} color="#15803D" />
              <span><strong>{official.role_label}</strong> · {official.scope_label}</span>
              <button onClick={logoutOfficial} className="btn btn-outline" style={{ padding: '3px 10px', fontSize: 11 }}><LogOut size={12} style={{ marginRight: 4 }} />Log out</button>
            </div>
          ) : (
            <button onClick={() => navigate('/login')} className="btn btn-outline" style={{ padding: '5px 12px', fontSize: 12 }}>
              <LogIn size={13} style={{ marginRight: 6 }} />Official login
            </button>
          )}
        </div>
        <DataBanner path={location.pathname} search={location.search} />
        {children}
      </main>
    </div>
  )
}
