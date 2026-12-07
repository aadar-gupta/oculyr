import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createClient } from '@supabase/supabase-js'
import { AccountConnectClient, supabaseTransport, UserRepository } from '@oculyr/api-client'
import type { SupabaseDataClient } from '@oculyr/api-client'
import { useAuth } from './auth-context'
import { CloudStore } from './cloud-store'
import { StudioContext } from './context'
import { ConnectStore } from './connect-store'
import { ConnectContext } from './connect-context'

export function CloudStudioProvider({ children }: { children: ReactNode }) {
  const auth = useAuth()
  const [store] = useState(() => {
    if (!auth.user || auth.config.kind !== 'configured' || !auth.controller) throw new Error('Verified cloud account required')
    const owner = auth.user.id; const epoch = auth.epoch; const controller = auth.controller
    // Data requests use a captured account/epoch token provider, never a mutable cross-account client.
    const client = createClient(auth.config.url, auth.config.key, { accessToken: () => controller.tokenFor(owner, epoch) })
    // Bound the SDK's recursive generic builder at the validated transport protocol.
    return new CloudStore(new UserRepository(supabaseTransport(client as unknown as SupabaseDataClient), owner),
      () => controller.invalidate('Your cloud session expired. Sign in again.'))
  })
  const [connect] = useState(() => {
    if (!auth.user || auth.config.kind !== 'configured' || !auth.controller) throw new Error('Verified cloud account required')
    const owner = auth.user.id; const epoch = auth.epoch; const controller = auth.controller
    return new ConnectStore(new AccountConnectClient({
      projectUrl: auth.config.url, publishableKey: auth.config.key, allowLocalhost: true,
    }, owner, () => controller.tokenFor(owner, epoch)), () => {
      const current = controller.getSnapshot()
      if (current.user?.id === owner && current.epoch === epoch) controller.invalidate('Your Connect session expired. Sign in again.')
    })
  })
  useEffect(() => {
    store.reload()
    function closing(event: BeforeUnloadEvent) { if (store.hasUnsavedChanges()) event.preventDefault() }
    function hidden() { if (document.hidden) void store.flush() }
    window.addEventListener('beforeunload', closing)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('beforeunload', closing)
      document.removeEventListener('visibilitychange', hidden)
      store.dispose()
      connect.dispose()
    }
  }, [store, connect])
  return <StudioContext.Provider value={store}><ConnectContext.Provider value={connect}>{children}</ConnectContext.Provider></StudioContext.Provider>
}
