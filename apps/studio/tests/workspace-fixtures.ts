import { createText as accountText, parseWorkspace as accountWorkspace, linesFromText } from '../src/model.js'
import type { Workspace } from '../src/model.js'

export const FIXTURE_OWNER = 'studio-model-test-owner'
export const createText = (title?: string, id?: string, now?: string) => accountText(title, id, now, FIXTURE_OWNER)
export const parseWorkspace = (value: unknown): Workspace => accountWorkspace(value, FIXTURE_OWNER)

/** Synthetic model fixtures only; never imported by the production application. */
export function sampleWorkspace(): Workspace {
  const now = '2026-12-06T00:00:00Z'
  return parseWorkspace({
    schema: 1, revision: 0, folders: [],
    scripts: [
      ['fixture-song', 'Fixture song', 'One\n\nThree\nFour\nFive'],
      ['fixture-speech', 'Fixture speech', 'Opening\nMiddle\nClosing'],
      ['fixture-long', 'Fixture long', 'Another opening\nAnother closing'],
    ].map(([id, title, text], index) => ({
      ...createText(title!, id!, now),
      textType: index === 0 ? 'song' : 'speech', defaultMode: index === 0 ? 'bpm' : 'manual',
      favourite: index === 0, cues: linesFromText(text!),
    })),
  })
}
