export type SyncMode = 'bpm' | 'time' | 'manual'
export type TextType = 'song' | 'speech'

export interface BpmPreset {
  readonly bpm: number
  readonly beatsPerCue: number
  readonly countdownBeats: number
  readonly startOffsetMs: number
}

export interface TimePreset {
  readonly durationMs: number
  readonly countdownMs: number
  readonly startOffsetMs: number
}

export interface ManualPreset {
  readonly countdownMs: number
  readonly startCueIndex: number
}

export interface SyncPresets {
  readonly bpm: BpmPreset
  readonly time: TimePreset
  readonly manual: ManualPreset
}

export interface Cue {
  readonly id: string
  readonly position: number
  readonly text: string
  readonly beatOverride?: number | null
  readonly durationOverrideMs?: number | null
}

export type CueLayout = 'current' | 'current-next' | 'previous-current-next'
export type TextAlignment = 'left' | 'center' | 'right'
export type TextSize = 'small' | 'medium' | 'large'
export type TextColour = 'pure-light' | 'neural-mint'

export interface DisplayPreferences {
  readonly layout: CueLayout
  readonly textSize: TextSize
  readonly alignment: TextAlignment
  readonly textColour: TextColour
  readonly showProgress: boolean
  readonly showCueCounter: boolean
  readonly showTiming: boolean
}

export interface Script {
  readonly id: string
  readonly ownerId: string
  readonly folderId: string | null
  readonly title: string
  readonly textType: TextType
  readonly description: string
  readonly defaultMode: SyncMode
  readonly presets: SyncPresets
  readonly display: DisplayPreferences
  readonly favourite: boolean
  readonly cues: readonly Cue[]
  readonly createdAt: string
  readonly updatedAt: string
  readonly lastPerformedAt: string | null
  readonly version: number
}

export interface Folder {
  readonly id: string
  readonly ownerId: string
  readonly name: string
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SetlistItem {
  readonly id: string
  readonly scriptId: string
  readonly position: number
}

export interface Setlist {
  readonly id: string
  readonly ownerId: string
  readonly name: string
  readonly items: readonly SetlistItem[]
  readonly createdAt: string
  readonly updatedAt: string
}

// Public metadata only; credentials/hashes belong to separate server contracts.
export interface Device {
  readonly id: string
  readonly ownerId: string
  readonly name: string
  readonly createdAt: string
  readonly lastSeenAt: string | null
  readonly revokedAt: string | null
}

export interface Profile {
  readonly id: string
  readonly displayName: string
}

export interface UserPreferences {
  readonly ownerId: string
  readonly theme: 'dark' | 'light' | 'system'
  readonly display: DisplayPreferences
}
