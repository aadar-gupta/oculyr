import { createContext } from 'react'
import type { SendStore } from './send-store'

export const HandoffContext = createContext<SendStore | null>(null)
