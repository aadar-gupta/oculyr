import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { HelpContext } from './help-context'
import type { TimingHelpState } from './help-context'

export function HelpProvider({ children }: { children: ReactNode }) {
  const [timing, setTiming] = useState<TimingHelpState>({ path: '', stage: 'dial' })
  const value = useMemo(() => ({ timing, setTiming }), [timing])
  return <HelpContext.Provider value={value}>{children}</HelpContext.Provider>
}
