import {
  createDefaultPresets, parseCues, parseIndex, parseNumber,
  parseSyncMode, parseSyncPresets,
} from '@oculyr/shared-types'
import type { Cue, SyncMode, SyncPresets } from '@oculyr/shared-types'
import { monotonicClock } from './clock.js'
import type { Clock } from './clock.js'
import { createTimeline, cueIndexAt } from './timeline.js'
import type { Timeline } from './timeline.js'

export type PlaybackStatus = 'idle' | 'countdown' | 'playing' | 'paused' | 'ended'

export interface PlaybackSnapshot {
  readonly status: PlaybackStatus
  readonly mode: SyncMode
  readonly presets: SyncPresets
  readonly cueIndex: number
  readonly cueCount: number
  readonly currentCue: Cue | null
  readonly previousCue: Cue | null
  readonly nextCue: Cue | null
  readonly positionMs: number | null
  readonly durationMs: number | null
  readonly cueProgress: number | null
  readonly progress: number
  readonly countdownRemainingMs: number
  readonly countdownBeatsRemaining: number | null
}

export interface PlaybackOptions {
  readonly cues: readonly Cue[]
  readonly mode?: SyncMode
  readonly presets?: SyncPresets
  readonly clock?: Clock
}

type Listener = (snapshot: PlaybackSnapshot) => void

function beatsRemaining(milliseconds: number, beatDurationMs: number): number {
  if (milliseconds === 0) return 0
  const beats = milliseconds / beatDurationMs
  const nearest = Math.round(beats)
  const tolerance = Number.EPSILON * 4 * Math.max(1, beats)
  return Math.max(1, Math.ceil(Math.abs(beats - nearest) <= tolerance ? nearest : beats))
}

/**
 * No internal timers. Call tick() from the host while active; commands reconcile
 * the same clock first. getSnapshot() is a stable, side-effect-free cached read.
 */
export class PlaybackEngine {
  readonly #clock: Clock
  readonly #cues: readonly Cue[]
  readonly #listeners = new Set<Listener>()
  #presets: SyncPresets
  #timeline: Timeline
  #status: PlaybackStatus = 'idle'
  #positionMs = 0
  #manualIndex = 0
  #countdownRemainingMs = 0
  #anchorMs = 0
  #anchorPositionMs = 0
  #anchorCountdownMs = 0
  #lastNow = -Infinity
  #snapshot: PlaybackSnapshot

  constructor(options: PlaybackOptions) {
    this.#clock = options.clock ?? monotonicClock
    this.#cues = parseCues(options.cues)
    this.#presets = parseSyncPresets(options.presets ?? createDefaultPresets())
    this.#timeline = createTimeline(this.#cues, options.mode ?? 'bpm', this.#presets)
    this.#reset()
    this.#snapshot = this.#makeSnapshot()
  }

  getSnapshot(): PlaybackSnapshot {
    return this.#snapshot
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener)
    return () => { this.#listeners.delete(listener) }
  }

  tick(): PlaybackSnapshot {
    this.#synchronize()
    return this.#publish()
  }

  /** Idempotent while running/ended; use restart() to replay a completed script. */
  start(): PlaybackSnapshot {
    const now = this.#synchronize()
    if (this.#status === 'idle' || this.#status === 'paused') this.#begin(now)
    return this.#publish()
  }

  pause(): PlaybackSnapshot {
    this.#synchronize()
    if (this.#isActive()) this.#status = 'paused'
    return this.#publish()
  }

  resume(): PlaybackSnapshot {
    const now = this.#synchronize()
    if (this.#status === 'paused') this.#begin(now)
    return this.#publish()
  }

  restart(): PlaybackSnapshot {
    const now = this.#synchronize()
    this.#reset()
    this.#begin(now)
    return this.#publish()
  }

  /** Return to the configured starting position without starting playback. */
  stop(): PlaybackSnapshot {
    this.#synchronize()
    this.#reset()
    return this.#publish()
  }

  /** Host maps one semantic select activation to this method, never two paths. */
  select(): PlaybackSnapshot {
    const now = this.#synchronize()
    if (this.#status === 'idle' || this.#status === 'paused') this.#begin(now)
    else if (this.#status === 'countdown') this.#status = 'paused'
    else if (this.#status === 'playing') {
      if (this.#timeline.mode === 'manual') this.#next(now)
      else this.#status = 'paused'
    }
    return this.#publish()
  }

  next(): PlaybackSnapshot {
    const now = this.#synchronize()
    if (this.#status !== 'ended') this.#next(now)
    return this.#publish()
  }

  previous(): PlaybackSnapshot {
    const now = this.#synchronize()
    if (this.#cues.length > 0) {
      const index = this.#currentIndex()
      this.#moveToCue(this.#status === 'ended' ? index : Math.max(0, index - 1), now)
    }
    return this.#publish()
  }

  /** Explicit navigation cancels countdown and resets the target cue's progress. */
  seekCue(index: number): PlaybackSnapshot {
    parseIndex(index, 'cueIndex')
    parseNumber(index, 'cueIndex', 0, this.#cues.length - 1)
    const now = this.#synchronize()
    this.#moveToCue(index, now)
    return this.#publish()
  }

  seekPosition(positionMs: number): PlaybackSnapshot {
    const timeline = this.#timeline
    if (timeline.mode === 'manual') throw new Error('Manual mode has no timed playhead')
    parseNumber(positionMs, 'positionMs', 0, timeline.totalDurationMs)
    const now = this.#synchronize()
    this.#positionMs = positionMs
    this.#countdownRemainingMs = 0
    if (positionMs === timeline.totalDurationMs) this.#end()
    else {
      if (this.#status === 'ended') this.#status = 'paused'
      if (this.#isActive()) this.#status = 'playing'
      this.#anchor(now)
    }
    return this.#publish()
  }

  /** Keep the current cue but restart its progress; do not apply the new preset's start offset. */
  switchMode(mode: SyncMode): PlaybackSnapshot {
    const selectedMode = parseSyncMode(mode)
    if (selectedMode === this.#timeline.mode) return this.tick()
    const timeline = createTimeline(this.#cues, selectedMode, this.#presets)
    const now = this.#synchronize()
    this.#replaceTimeline(timeline, now)
    return this.#publish()
  }

  /** Updating one preset never discards any other mode's saved settings. */
  setPreset<M extends SyncMode>(mode: M, preset: SyncPresets[M]): PlaybackSnapshot {
    const selectedMode = parseSyncMode(mode)
    const presets = parseSyncPresets({ ...this.#presets, [selectedMode]: preset })
    const timeline = createTimeline(this.#cues, selectedMode, presets)
    const now = this.#synchronize()
    this.#presets = presets
    if (selectedMode === this.#timeline.mode) this.#replaceTimeline(timeline, now)
    return this.#publish()
  }

  #isActive(): boolean {
    return this.#status === 'playing' || this.#status === 'countdown'
  }

  #readNow(): number {
    const now = parseNumber(this.#clock(), 'clock.now', 0, Number.MAX_VALUE)
    if (now < this.#lastNow) throw new RangeError('Clock must be monotonic')
    this.#lastNow = now
    return now
  }

  #synchronize(): number {
    const now = this.#readNow()
    if (!this.#isActive()) return now
    const elapsed = now - this.#anchorMs
    this.#countdownRemainingMs = Math.max(0, this.#anchorCountdownMs - elapsed)
    if (this.#countdownRemainingMs > 0) {
      this.#status = 'countdown'
    } else {
      this.#status = 'playing'
      if (this.#timeline.mode !== 'manual') {
        // Always derive from the anchor, never from the previous render/timer tick.
        this.#positionMs = Math.min(
          this.#timeline.totalDurationMs,
          this.#anchorPositionMs + Math.max(0, elapsed - this.#anchorCountdownMs),
        )
        if (this.#positionMs >= this.#timeline.totalDurationMs) this.#end()
      }
    }
    return now
  }

  #reset(): void {
    this.#status = 'idle'
    this.#countdownRemainingMs = this.#timeline.countdownMs
    if (this.#timeline.mode === 'manual') {
      this.#manualIndex = this.#timeline.startCueIndex
      this.#positionMs = 0
    } else this.#positionMs = this.#timeline.startOffsetMs
  }

  #begin(now: number): void {
    if (this.#cues.length === 0
      || (this.#timeline.mode !== 'manual' && this.#positionMs >= this.#timeline.totalDurationMs)) {
      this.#end()
      return
    }
    this.#status = this.#countdownRemainingMs > 0 ? 'countdown' : 'playing'
    this.#anchor(now)
  }

  #anchor(now: number): void {
    this.#anchorMs = now
    this.#anchorPositionMs = this.#positionMs
    this.#anchorCountdownMs = this.#countdownRemainingMs
  }

  #end(): void {
    this.#status = 'ended'
    this.#countdownRemainingMs = 0
    if (this.#timeline.mode === 'manual') this.#manualIndex = Math.max(0, this.#cues.length - 1)
    else this.#positionMs = this.#timeline.totalDurationMs
  }

  #currentIndex(): number {
    if (this.#cues.length === 0) return -1
    if (this.#timeline.mode === 'manual') return this.#manualIndex
    return Math.min(this.#cues.length - 1, cueIndexAt(this.#timeline, this.#positionMs))
  }

  #next(now: number): void {
    const index = this.#currentIndex()
    if (index + 1 >= this.#cues.length) this.#end()
    else this.#moveToCue(index + 1, now)
  }

  #moveToCue(index: number, now: number): void {
    if (this.#timeline.mode === 'manual') this.#manualIndex = index
    else {
      const entry = this.#timeline.entries[index]
      if (!entry) throw new RangeError('Cue index outside timeline')
      this.#positionMs = entry.startMs
    }
    this.#countdownRemainingMs = 0
    if (this.#status === 'ended') this.#status = 'paused'
    if (this.#isActive()) this.#status = 'playing'
    this.#anchor(now)
  }

  #replaceTimeline(timeline: Timeline, now: number): void {
    const index = this.#currentIndex()
    const ended = this.#status === 'ended'
    this.#timeline = timeline
    if (this.#status === 'idle') {
      this.#reset()
      return
    }
    if (index >= 0) this.#moveToCue(index, now)
    else {
      this.#positionMs = 0
      this.#countdownRemainingMs = 0
    }
    if (ended) this.#end()
  }

  #makeSnapshot(): PlaybackSnapshot {
    const timeline = this.#timeline
    const index = this.#currentIndex()
    const entry = timeline.mode === 'manual' ? undefined : timeline.entries[index]
    const cueProgress = entry
      ? this.#status === 'ended' ? 1
        : Math.min(1, Math.max(0, (this.#positionMs - entry.startMs) / entry.durationMs))
      : null
    const progress = this.#status === 'ended' ? 1
      : timeline.mode === 'manual'
        ? Math.max(0, index) / Math.max(1, this.#cues.length)
        : timeline.totalDurationMs === 0 ? 0 : this.#positionMs / timeline.totalDurationMs
    return Object.freeze({
      status: this.#status, mode: timeline.mode, presets: this.#presets,
      cueIndex: index, cueCount: this.#cues.length,
      currentCue: timeline.cues[index] ?? null,
      previousCue: timeline.cues[index - 1] ?? null,
      nextCue: timeline.cues[index + 1] ?? null,
      positionMs: timeline.mode === 'manual' ? null : this.#positionMs,
      durationMs: timeline.mode === 'manual' ? null : timeline.totalDurationMs,
      cueProgress, progress,
      countdownRemainingMs: this.#countdownRemainingMs,
      countdownBeatsRemaining: timeline.mode === 'bpm' && timeline.beatDurationMs
        ? beatsRemaining(this.#countdownRemainingMs, timeline.beatDurationMs) : null,
    })
  }

  #publish(): PlaybackSnapshot {
    const next = this.#makeSnapshot()
    const keys = Object.keys(next) as (keyof PlaybackSnapshot)[]
    if (keys.some(key => next[key] !== this.#snapshot[key])) {
      this.#snapshot = next
      for (const listener of [...this.#listeners]) listener(next)
    }
    return this.#snapshot
  }
}
