import { createContext } from 'react'
import type { Surroundings } from './live-palette'

export const SurroundingsContext = createContext<Surroundings>('light')
