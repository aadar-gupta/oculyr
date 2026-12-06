import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createClient } from '@supabase/supabase-js'
import { supabaseTransport, UserRepository } from '@oculyr/api-client'
import type { SupabaseDataClient } from '@oculyr/api-client'
import { useAuth } from './auth-context'
import { CloudStore } from './cloud-store'
import { StudioContext } from './context'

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
    }
  }, [store])
  return <StudioContext.Provider value={store}>{children}</StudioContext.Provider>
}
