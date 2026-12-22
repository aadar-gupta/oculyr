import type { PlaybackSnapshot } from '@oculyr/sync'
import { MAX_BPM, MIN_BPM } from '@oculyr/shared-types'

export const BPM_BEAT_CYCLE = 4

export function bpmBeat(snapshot: Pick<PlaybackSnapshot, 'mode' | 'status' | 'positionMs' | 'countdownRemainingMs' | 'presets'>): number | null {
  if (snapshot.mode !== 'bpm' || snapshot.status !== 'playing' && snapshot.status !== 'paused' ||
    snapshot.countdownRemainingMs > 0 || snapshot.positionMs === null || !Number.isFinite(snapshot.positionMs) ||
    snapshot.positionMs < 0) return null
  const bpm = snapshot.presets.bpm.bpm
  if (!Number.isFinite(bpm) || bpm < MIN_BPM || bpm > MAX_BPM) return null
  const elapsedBeats = snapshot.positionMs / (60_000 / bpm)
  const nearest = Math.round(elapsedBeats)
  const tolerance = Number.EPSILON * 4 * Math.max(1, elapsedBeats)
  const whole = Math.floor(Math.abs(elapsedBeats - nearest) <= tolerance ? nearest : elapsedBeats)
  return whole % BPM_BEAT_CYCLE + 1
}
