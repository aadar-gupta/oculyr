import { describe, expect, it } from 'vitest'
import { createDefaultDisplay, createDefaultPresets, parseScript } from '@oculyr/shared-types'
import { modeForContent, modesForContent, supportsBpm } from '../src/content-policy.js'
import { SAMPLE_SCRIPTS } from './sample-scripts.js'

describe('Live content policy', () => {
  it('offers BPM/manual for songs and rejects stale time selection', () => {
    const song = { textType: 'song' as const }
    expect(modesForContent(song)).toEqual(['bpm', 'manual'])
    expect(Object.isFrozen(modesForContent(song))).toBe(true)
    expect(supportsBpm(song)).toBe(true)
    expect(modeForContent(song, 'bpm')).toBe('bpm')
    expect(modeForContent(song, 'manual')).toBe('manual')
    expect(modeForContent(song, 'time')).toBe('bpm')
  })
  it('offers manual/time for speech and rejects stale BPM selection', () => {
    const speech = { textType: 'speech' as const }
    expect(modesForContent(speech)).toEqual(['manual', 'time'])
    expect(supportsBpm(speech)).toBe(false)
    expect(modeForContent(speech, 'bpm')).toBe('manual')
    expect(modeForContent(speech, 'manual')).toBe('manual')
    expect(modeForContent(speech, 'time')).toBe('time')
  })
  it('treats legacy scripts as speech without discarding independent presets', () => {
    const legacy = parseScript({
      id: 'legacy', ownerId: 'local-sample', title: 'Old text', description: '', favourite: false,
      defaultMode: 'bpm', presets: createDefaultPresets(), display: createDefaultDisplay(), cues: [],
      createdAt: '2026-12-06T00:00:00Z', updatedAt: '2026-12-06T00:00:00Z', version: 0,
    })
    expect(modeForContent(legacy, legacy.defaultMode)).toBe('manual')
    expect(legacy.presets).toEqual(createDefaultPresets())
  })
  it('classifies synthetic regression texts and defaults speech to manual', () => {
    expect(SAMPLE_SCRIPTS.map(script => [script.id, script.textType, script.defaultMode])).toEqual([
      ['first-light', 'song', 'bpm'], ['opening-notes', 'speech', 'manual'], ['long-verse', 'speech', 'manual'],
    ])
  })
})
