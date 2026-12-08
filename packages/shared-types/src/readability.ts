import { MAX_CUE_CHARACTERS } from './constants.js'
import type { Cue } from './types.js'

export interface CueLengthIssue {
  readonly line: number
  readonly characters: number
}

/** Count Unicode code points, including whitespace; never trim or normalize writing. */
export function countCueCharacters(text: string): number {
  return Array.from(text).length
}

/** One-based displayed line numbers, without copying private cue text into diagnostics. */
export function cueLengthIssues(cues: readonly Pick<Cue, 'text'>[]): readonly CueLengthIssue[] {
  return Object.freeze(cues.flatMap((cue, index) => {
    const characters = countCueCharacters(cue.text)
    return characters > MAX_CUE_CHARACTERS ? [Object.freeze({ line: index + 1, characters })] : []
  }))
}
