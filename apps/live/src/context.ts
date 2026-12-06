import { createContext, useContext } from 'react'
import type { DisplayPreferences, Script, SyncMode, SyncPresets } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'

export interface LiveSession {
  readonly scriptId: string
  readonly engine: PlaybackEngine
}

interface LiveState {
  readonly session: LiveSession | null
  readonly activePath: string
  readonly preparationId: number
  readonly presetIssue: string | null
  readonly offlineStatus: string
  readonly presetsFor: (script: Script) => SyncPresets
  readonly applyPreset: <M extends SyncMode>(script: Script, mode: M, preset: SyncPresets[M], save: boolean) => boolean
  readonly modeFor: (script: Script) => SyncMode
  readonly setMode: (id: string, mode: SyncMode) => void
  readonly display: DisplayPreferences
  readonly setDisplay: (patch: Partial<DisplayPreferences>) => void
  readonly countdownFor: (script: Script) => boolean
  readonly setCountdown: (script: Script, enabled: boolean) => void
  readonly begin: (script: Script) => void
  readonly exit: () => void
}

export const LiveContext = createContext<LiveState | null>(null)

export function useLive(): LiveState {
  const state = useContext(LiveContext)
  if (!state) throw new Error('Live components must render inside LiveProvider')
  return state
}
