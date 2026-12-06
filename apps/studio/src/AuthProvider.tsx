import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import { createClient } from '@supabase/supabase-js'
import { cloudConfig } from './auth-config'
import { SessionStorage } from './session-storage'
import { AuthController } from './auth-controller'
import { AuthContext } from './auth-context'

const config = cloudConfig(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)
const storage = new SessionStorage(config.kind === 'configured' ? config.storageKey : 'oculyr.studio.auth.')
const client = config.kind === 'configured' ? createClient(config.url, config.key, {
  auth: { storage, storageKey: config.storageKey, flowType: 'pkce', detectSessionInUrl: false, persistSession: true, autoRefreshToken: true },
}) : null
const controller = client ? new AuthController(client.auth) : null
const initial = Object.freeze({ user: null, checking: false, recovery: false, epoch: 0, message: null })
const read = () => controller?.getSnapshot() ?? initial
const subscribe = (listener: () => void) => controller?.subscribe(listener) ?? (() => {})

export function AuthProvider({ children }: { children: ReactNode }) {
  const state = useSyncExternalStore(subscribe, read)
  const storageIssue = useSyncExternalStore(storage.subscribe, storage.getSnapshot)
  const [local, setLocalState] = useState(() => {
    if (config.kind === 'unconfigured') return true
    try { return sessionStorage.getItem('oculyr.studio.local-mode') === 'true' } catch { return false }
  })
  useEffect(() => { controller?.start(); return () => controller?.stop() }, [])
  const setLocal = useCallback((value: boolean) => {
    setLocalState(value)
    try { sessionStorage.setItem('oculyr.studio.local-mode', String(value)) } catch { /* Choice remains tab-memory-only. */ }
  }, [])
  async function logout() {
    controller?.invalidate('Signed out.')
    try { await client?.auth.signOut({ scope: 'local' }) } finally { storage.clear() }
  }
  return <AuthContext.Provider value={{ ...state, config, client, controller, storageIssue, local, setLocal, logout }}>
    {children}
  </AuthContext.Provider>
}
