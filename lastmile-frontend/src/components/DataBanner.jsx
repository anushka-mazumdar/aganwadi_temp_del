import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Database } from 'lucide-react'
import { api } from '../services/api'

// Pages calculated from the supply movement file: the banner says whether that file is demo or department data.
const MOVEMENT_PAGES = ['/supply', '/tracking', '/predict', '/alerts', '/distribution', '/integration']

let cached = null

export default function DataBanner({ path, search = '' }) {
  const [status, setStatus] = useState(cached)
  const movement = MOVEMENT_PAGES.includes(path)
  useEffect(() => {
    if (!movement || cached) return
    api.getSupplyStatus().then(s => { cached = s; setStatus(s) }).catch(() => {})
  }, [movement])

  const box = (tone, Icon, children) => (
    <div role="note" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 13, padding: '10px 14px', borderRadius: 10, marginBottom: 16,
      background: tone === 'demo' ? '#FFFBEB' : '#F0F9FF', border: `1px solid ${tone === 'demo' ? '#FDE68A' : '#BAE6FD'}`, color: tone === 'demo' ? '#92400E' : '#075985' }}>
      <Icon size={15} style={{ flexShrink: 0, marginTop: 2 }} /><div>{children}</div>
    </div>
  )

  if (path === '/supply' && new URLSearchParams(search).get('source') === 'department') {
    return box('real', Database, <><strong>Real department records</strong>: deliveries loaded in the Data Manager, with confirmations from Anganwadi workers (app, IVR, handshake) applied.</>)
  }
  if (!movement || !status) return null
  if (!status.loaded) {
    return box('demo', Database, <>No supply movement data is loaded. Upload it in the <Link to="/data">Data Manager</Link> (Supply movements).</>)
  }
  return null
}
