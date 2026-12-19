import { createContext, useContext, useSyncExternalStore } from 'react'
import type { GlassesStore } from './glasses-store'

export const GlassesContext = createContext<GlassesStore | null>(null)
export function useGlasses() {
  const store = useContext(GlassesContext)
  if (!store) throw new Error('Verified glasses account context required')
  return { store, state: useSyncExternalStore(store.subscribe, store.getSnapshot) }
}
