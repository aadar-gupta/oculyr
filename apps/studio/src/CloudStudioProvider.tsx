import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { createClient } from '@supabase/supabase-js'
import { GlassesAccountClient, HandoffAccountClient, supabaseTransport, UserRepository } from '@oculyr/api-client'
import type { SupabaseDataClient } from '@oculyr/api-client'
import { useAuth } from './auth-context'
import { CloudStore } from './cloud-store'
import { StudioContext } from './context'
import { SendStore } from './send-store'
import { HandoffContext } from './handoff-context'
import { GlassesContext } from './glasses-context'
import { GlassesStore } from './glasses-store'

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
  const [glasses] = useState(() => {
    if (!auth.user || auth.config.kind !== 'configured' || !auth.controller) throw new Error('Verified cloud account required')
    const owner = auth.user.id; const epoch = auth.epoch; const controller = auth.controller; const config = auth.config
    return new GlassesStore(owner, () => new GlassesAccountClient({
      projectUrl: config.url, publishableKey: config.key, allowLocalhost: true,
    }, owner, () => controller.tokenFor(owner, epoch)), () => {
      const current = controller.getSnapshot()
      if (current.user?.id === owner && current.epoch === epoch) controller.invalidate('Your glasses account session expired. Sign in again.')
    })
  })
  const [handoff] = useState(() => {
    if (!auth.user || auth.config.kind !== 'configured' || !auth.controller) throw new Error('Verified cloud account required')
    const owner = auth.user.id; const epoch = auth.epoch; const controller = auth.controller; const config = auth.config
    return new SendStore(() => new HandoffAccountClient({
      projectUrl: config.url, publishableKey: config.key, allowLocalhost: true,
    }, owner, () => controller.tokenFor(owner, epoch)), store, () => {
      const current = controller.getSnapshot()
      if (current.user?.id === owner && current.epoch === epoch) controller.invalidate('Your session could not be verified. Sign in again.')
    })
  })
  useEffect(() => {
    store.reload()
    handoff.start()
    glasses.start()
    function visibilityChanged() { glasses.setVisible(!document.hidden) }
    visibilityChanged()
    document.addEventListener('visibilitychange', visibilityChanged)
    function closing(event: BeforeUnloadEvent) {
      if (!store.hasUnsavedChanges()) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', closing)
    return () => {
      window.removeEventListener('beforeunload', closing)
      document.removeEventListener('visibilitychange', visibilityChanged)
      store.dispose()
      handoff.dispose()
      glasses.dispose()
    }
  }, [store, handoff, glasses])
  return <StudioContext.Provider value={store}><HandoffContext.Provider value={handoff}>
    <GlassesContext.Provider value={glasses}>{children}</GlassesContext.Provider>
  </HandoffContext.Provider></StudioContext.Provider>
}
