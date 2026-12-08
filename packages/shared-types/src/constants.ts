export const BRAND = Object.freeze({
  name: 'Oculyr',
  tagline: 'In sight. In sync.',
  studio: 'Oculyr Studio',
  live: 'Oculyr Live',
  sync: 'Oculyr Sync',
  connect: 'Oculyr Connect',
  palette: Object.freeze({
    obsidian: '#080B10',
    graphite: '#161D27',
    neuralMint: '#B4F6D8',
    pureLight: '#F5F7FA',
    slate: '#8994A5',
  }),
})

export const MIN_BPM = 1
export const MAX_BPM = 300
export const DEFAULT_BPM = 120
export const DEFAULT_BEATS_PER_CUE = 4
export const MIN_DURATION_MS = 1_000
// Change this one limit to reduce both validation and selector maximums.
export const MAX_DURATION_MS = 600_000
export const DEFAULT_DURATION_MS = 4_000
export const MS_PER_MINUTE = 60_000
export const MAX_TIMELINE_MS = Number.MAX_SAFE_INTEGER
// Readability policy for new Live sessions, not a saved-document schema limit.
export const MAX_CUE_CHARACTERS = 80

export const TAP_INTERVAL_WINDOW = 8
export const MIN_CONFIRM_TAPS = 4
export const DUPLICATE_TAP_THRESHOLD_MS = 80
export const BPM_TAP_RESET_MS = MS_PER_MINUTE / MIN_BPM + 5_000
export const TIME_TAP_RESET_MS = MAX_DURATION_MS + 30_000
export const STABLE_TAP_VARIATION = 0.1
