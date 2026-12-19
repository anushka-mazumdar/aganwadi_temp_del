import { useNavigate } from 'react-router-dom'
import {
  Brain, TrendingUp, MapPin, Package, AlertCircle, Radio, ShieldCheck, Smartphone, Newspaper
} from 'lucide-react'
import { PILOT_MODE } from '../config/demo'
import { api } from '../services/api'

// What the pilot delivers, all on real department records or worker entries.
const PILOT_FEATURES = [
  { icon: Radio, title: 'Track every shipment, MLS point to Anganwadi',
    text: 'Eggs and BS kits today, from the department dispatch records; Rice, Dal, P. Oil, Milk and Balamrutham once their dispatch records are shared. On Time / Delayed / Delivered at State, District, Project, Sector and AWC level.' },
  { icon: Brain, title: 'AI delay prediction and alerts',
    text: 'A model that learns from delivery history flags shipments likely to be late, with reasons, and alerts the right official (Supervisor, CDPO, DCDA, State) before stock runs out.' },
  { icon: ShieldCheck, title: 'Proof of delivery, end to end',
    text: 'Supplier, driver, Anganwadi centre and family each confirm: delivery handshake code, one-tap receipt by the worker, and a Telugu phone confirmation from mothers for take-home ration. Supplier payments can be matched to this proof.' },
  { icon: Smartphone, title: 'Telugu app for Anganwadi workers',
    text: 'Works on any smartphone, even offline: confirm deliveries, record stock and daily use, report problems, and send the monthly report in one tap.' },
  { icon: Package, title: 'Stock-out and expiry warnings',
    text: 'Days of stock left per item, expiry alerts before rations spoil, and a suggested indent for next month at every centre.' },
  { icon: Newspaper, title: 'Weekly brief for CDPOs',
    text: 'One WhatsApp-ready message a week per ICDS project, in Telugu or English, listing what to act on first.' },
]

const LEGACY_FEATURES = [
  { icon: Brain, title: 'AI Delivery Prediction', text: 'A model trained on the department dispatch history flags deliveries likely to be late, with reasons.' },
  { icon: MapPin, title: 'Route Optimisation', text: 'Short visiting order through every Anganwadi centre in a sector, with the supplier vehicle and load from the department records.' },
  { icon: Package, title: 'Inventory & Demand Forecasting', text: 'Indent, dispatch and receipt for every centre, and next month indent forecast from the last three months.' },
  { icon: AlertCircle, title: 'NLP Grievance Analysis', text: 'Keyword-based text classification and sentiment analysis for grievance prioritisation and POSHAN Tracker integration.' },
  { icon: Radio, title: 'Live Tracking & Monitoring', text: 'Live delivery feed with AI risk scoring across all districts for proactive supply chain management.' },
  { icon: TrendingUp, title: 'Offline-First Sync', text: 'Lightweight model deployment for low-bandwidth environments with automatic data sync when connectivity restores.' },
]

export default function Landing() {
  const navigate = useNavigate()

  return (
    <div className="landing">
      <nav className="landing-nav">
        <div className="landing-logo-wrap">
          <img src="/logo11.png" alt="YellowSense" className="landing-logo" />
          <div className="landing-brand">
            <h1>YellowSense Technologies</h1>
            <p>Innovation Partner</p>
          </div>
        </div>
        <button className="landing-nav-btn" onClick={() => navigate('/dashboard')}>
          Launch Platform
        </button>
      </nav>

      <div className="landing-hero">
        <div className="landing-badge">IndiaAI Innovation Challenge 2026</div>
        <h2>LastMile AI Platform</h2>
        <p>
          AI-enabled monitoring and predictive analysis for last-mile delivery of essential government supplies
          to Anganwadi centres across remote and tribal areas of Andhra Pradesh.
        </p>
        <div className="landing-cta">
          <button className="btn-hero btn-hero-primary" onClick={() => navigate('/dashboard')}>
            <Radio size={18} />
            Go to Dashboard
          </button>
          <a 
            href={api.docsUrl}
            target="_blank" 
            rel="noreferrer"
            className="btn-hero btn-hero-outline"
          >
            API Documentation
          </a>
        </div>
      </div>

      <div className="landing-features">
        {(PILOT_MODE ? PILOT_FEATURES : LEGACY_FEATURES).map(({ icon: Icon, title, text }) => (
          <div className="feature-card" key={title}>
            <div className="feature-icon"><Icon size={28} strokeWidth={2.5} /></div>
            <h3>{title}</h3>
            <p>{text}</p>
          </div>
        ))}
      </div>

      <div className="landing-footer">
        <strong>Women Development & Child Welfare Department</strong> | Andhra Pradesh<br />
        Built by <strong>YellowSense Technologies</strong> | Problem Statement: Last-Mile Delivery Optimisation
      </div>
    </div>
  )
}
