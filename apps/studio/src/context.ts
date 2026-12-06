import { createContext, useContext, useSyncExternalStore } from 'react'
import type { StudioStorePort } from './store.js'

export const StudioContext = createContext<StudioStorePort | null>(null)

export function useStudio() {
  const store = useContext(StudioContext)
  if (!store) throw new Error('StudioProvider is required')
  return { store, ...useSyncExternalStore(store.subscribe, store.getSnapshot) }
}
