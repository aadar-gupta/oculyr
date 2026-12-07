import { createContext } from 'react'
import type { HandoffStore } from './handoff-store'

export const HandoffContext = createContext<HandoffStore | null>(null)
