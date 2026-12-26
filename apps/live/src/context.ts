import { createContext, useContext } from 'react'
import type { DisplayPreferences, Script, SyncMode, SyncPresets } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'
import type { ReceiverSnapshot } from './receiver-store'
import type { LibrarySnapshot, LibraryStore } from './library-store'

export const DisplaySizeContext = createContext(600)
export interface LiveSession {
  readonly scriptId: string
  readonly engine: PlaybackEngine
}

export interface HeaderTargets {
  readonly home: HTMLElement | null
  readonly performance: HTMLElement | null
  readonly settings: HTMLElement | null
}

interface LiveState {
  readonly library: LibrarySnapshot | null
  readonly libraryStore: LibraryStore | null
  readonly registerHeaderTargets: (targets: HeaderTargets) => () => void
  readonly focusHeader: (target: keyof HeaderTargets) => void
  readonly receive: ReceiverSnapshot
  readonly receiveAvailable: boolean
  readonly receiveIssue: string | null
  readonly startReceive: () => Promise<boolean>
  readonly resumeReceive: () => void
  readonly expireReceive: () => void
  readonly cancelReceive: () => void
  readonly interruptReceive: () => void
  readonly receiveInterrupt: number
  readonly scriptFor: (id: string | undefined) => Script | undefined
  readonly session: LiveSession | null
  readonly activePath: string
  readonly preparationId: number
  readonly presetIssue: string | null
  readonly offlineStatus: string
  readonly presetsFor: (script: Script) => SyncPresets
  readonly applyPreset: <M extends SyncMode>(script: Script, mode: M, preset: SyncPresets[M]) => boolean
  readonly modeFor: (script: Script) => SyncMode
  readonly setMode: (id: string, mode: SyncMode) => void
  readonly display: DisplayPreferences
  readonly showBeats: boolean
  readonly setShowBeats: (show: boolean) => void
  readonly showPlaybackStatus: boolean
  readonly setShowPlaybackStatus: (show: boolean) => void
  readonly setDisplay: (patch: Partial<DisplayPreferences>) => void
  readonly begin: (script: Script, mode?: SyncMode, presets?: SyncPresets) => void
  readonly endSession: () => void
  readonly disconnectGlasses: () => void
  readonly goHome: () => void
}

export const LiveContext = createContext<LiveState | null>(null)

export function useLive(): LiveState {
  const state = useContext(LiveContext)
  if (!state) throw new Error('Live components must render inside LiveProvider')
  return state
}
