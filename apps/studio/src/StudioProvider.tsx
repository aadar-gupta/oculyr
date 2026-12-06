import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { StudioContext } from './context'
import { StudioStore } from './store'
import { WORKSPACE_KEY } from './model'

export function StudioProvider({ children }: { children: ReactNode }) {
  const [store] = useState(() => new StudioStore())
  useEffect(() => {
    function external(event: StorageEvent) {
      if (event.key === WORKSPACE_KEY || event.key === null) store.receiveStorageChange()
    }
    function closing(event: BeforeUnloadEvent) {
      if (store.hasUnsavedChanges()) event.preventDefault()
    }
    function hidden() { if (document.hidden) void store.flush() }
    window.addEventListener('storage', external)
    window.addEventListener('beforeunload', closing)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('storage', external)
      window.removeEventListener('beforeunload', closing)
      document.removeEventListener('visibilitychange', hidden)
      store.dispose()
    }
  }, [store])
  return <StudioContext.Provider value={store}>{children}</StudioContext.Provider>
}
