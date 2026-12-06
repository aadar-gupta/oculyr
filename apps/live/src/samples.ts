import { createDefaultDisplay, createDefaultPresets, parseScript } from '@oculyr/shared-types'
import type { Script } from '@oculyr/shared-types'

const originals = [
  {
    id: 'first-light',
    textType: 'song',
    title: 'First Light',
    description: 'Original sample lyrics',
    lines: ['Find your rhythm.', '', 'Keep your words in sight.', 'Let the moment carry you.', 'Stay in sync.'],
  },
  {
    id: 'opening-notes',
    textType: 'speech',
    title: 'Opening Notes',
    description: 'Original sample speech',
    lines: [
      'Every performance starts with a moment of courage.',
      'Take a breath. Make space for your voice.',
      'Your next word is already in sight.',
    ],
  },
  {
    id: 'long-verse',
    textType: 'speech',
    title: 'Long Verse',
    description: 'Wrapping and scroll sample',
    lines: [
      'When the room gets louder, keep your attention on the people in front of you. '
      + 'This longer cue is designed to wrap naturally rather than disappear beyond the edge of the display. '
      + 'Read at your own pace, leave room for a breath, and let each idea arrive clearly. '
      + 'Directionally focus the cue region to scroll when a passage needs more space.',
      'A-long-unbroken-sample-word-to-check-that-cue-content-wraps-without-pushing-controls-off-the-display.',
      'Finish with confidence.',
    ],
  },
]

/** Bundled original samples only. No account, pairing, or cloud synchronization is implied. */
export const SAMPLE_SCRIPTS: readonly Script[] = Object.freeze(originals.map(sample => parseScript({
  id: sample.id,
  ownerId: 'local-sample',
  folderId: null,
  title: sample.title,
  textType: sample.textType,
  description: sample.description,
  defaultMode: sample.textType === 'song' ? 'bpm' : 'manual',
  presets: createDefaultPresets(),
  display: createDefaultDisplay(),
  favourite: false,
  cues: sample.lines.map((text, position) => ({ id: `${sample.id}-${position}`, position, text })),
  createdAt: '2026-12-06T00:00:00Z',
  updatedAt: '2026-12-06T00:00:00Z',
  lastPerformedAt: null,
  version: 1,
})))

export function findSample(id: string | undefined): Script | undefined {
  return SAMPLE_SCRIPTS.find(script => script.id === id)
}
