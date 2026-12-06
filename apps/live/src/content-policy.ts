import type { Script, SyncMode } from '@oculyr/shared-types'

const SONG_MODES: readonly SyncMode[] = Object.freeze(['bpm', 'manual'])
const SPEECH_MODES: readonly SyncMode[] = Object.freeze(['manual', 'time'])

/** Unclassified legacy content uses speech's non-musical modes. */
export function modesForContent(script: Pick<Script, 'textType'>): readonly SyncMode[] {
  return script.textType === 'song' ? SONG_MODES : SPEECH_MODES
}

export function supportsBpm(script: Pick<Script, 'textType'>): boolean {
  return modesForContent(script).includes('bpm')
}

export function modeForContent(script: Pick<Script, 'textType'>, mode: SyncMode): SyncMode {
  const modes = modesForContent(script)
  return modes.includes(mode) ? mode : modes[0]!
}
