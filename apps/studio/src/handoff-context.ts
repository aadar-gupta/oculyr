import { createContext } from 'react'
import type { OfferStore } from './offer-store'

export const HandoffContext = createContext<OfferStore | null>(null)
