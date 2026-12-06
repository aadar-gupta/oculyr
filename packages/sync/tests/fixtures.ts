import { createDefaultPresets } from '@oculyr/shared-types'
import type { Cue, SyncMode, SyncPresets } from '@oculyr/shared-types'
import { PlaybackEngine } from '@oculyr/sync'

export function sampleCues(length = 4): readonly Cue[] {
  return Array.from({ length }, (_, position) => ({
    id: `cue-${position}`, position, text: position === 1 ? '' : `Cue ${position}`,
  }))
}

export function fixture(mode: SyncMode = 'bpm', presets: SyncPresets = createDefaultPresets()) {
  let now = 0
  const engine = new PlaybackEngine({ cues: sampleCues(), mode, presets, clock: () => now })
  return {
    engine,
    advance: (milliseconds: number) => { now += milliseconds; return engine.tick() },
    setClock: (milliseconds: number) => { now = milliseconds },
  }
}
