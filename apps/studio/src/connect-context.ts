import { createContext } from 'react'
import type { ConnectStore } from './connect-store'

export const ConnectContext = createContext<ConnectStore | null>(null)
