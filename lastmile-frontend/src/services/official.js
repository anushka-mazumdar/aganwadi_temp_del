// Official login session (Supervisor, CDPO/BCA, DCDA/DPA, State), kept in this browser.
// The worker app (/aww) keeps its own login separately.
import { useEffect, useState } from 'react'
import { api } from './api'

const KEY = 'official-session'
const listeners = new Set()

function read() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null') } catch { return null }
}

let session = read()
if (session?.token && typeof window !== 'undefined' && !window.location.pathname.startsWith('/aww')) {
  api.setAuthToken(session.token)
}

function emit() { listeners.forEach(fn => fn(session)) }

export function setOfficialSession(s) {
  session = s
  try { s ? localStorage.setItem(KEY, JSON.stringify(s)) : localStorage.removeItem(KEY) } catch { /* storage unavailable */ }
  api.setAuthToken(s?.token || null)
  emit()
}

export async function logoutOfficial() {
  try { await api.logout() } catch { /* already logged out */ }
  setOfficialSession(null)
}

// Check the saved login once per page load; drop it if the server no longer accepts it.
let checked = false
export function useOfficial() {
  const [s, setS] = useState(session)
  useEffect(() => {
    listeners.add(setS)
    if (!checked && session?.token) {
      checked = true
      api.officialMe()
        .then(me => setOfficialSession({ ...session, official: me }))
        .catch(e => { if (e.status === 401) setOfficialSession(null) })
    }
    return () => listeners.delete(setS)
  }, [])
  return s?.official || null
}
