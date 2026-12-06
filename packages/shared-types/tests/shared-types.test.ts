import { describe, expect, it } from 'vitest'
import {
  BRAND, MAX_BPM, MAX_DURATION_MS, STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS,
  ValidationError, createDefaultDisplay, createDefaultPresets, parseBpm, parseBpmPreset,
  parseCue, parseCues, parseDisplayPreferences, parseDurationMs, parseIndex, parseManualPreset,
  parseNumber, parsePositive, parseRecord, parseScript, parseString, parseSyncMode,
  parseSyncPresets, parseTimePreset, stepBpm, stepDurationMs,
} from '@oculyr/shared-types'

describe('numeric validation and defaults', () => {
  it.each([1, 120, 137.5, MAX_BPM])('accepts BPM %s', bpm => {
    expect(parseBpm(bpm)).toBe(bpm)
  })

  it.each([0, -1, 300.001, NaN, Infinity, -Infinity, '120', null, undefined])(
    'rejects invalid BPM %s', value => { expect(() => parseBpm(value)).toThrow(ValidationError) },
  )

  it.each([1_000, 1_234.5, 59_000, 60_000, MAX_DURATION_MS])('accepts duration %s', value => {
    expect(parseDurationMs(value)).toBe(value)
  })

  it.each([999.9, 0, -1, MAX_DURATION_MS + 1, NaN, Infinity, '1000'])(
    'rejects invalid duration %s', value => { expect(() => parseDurationMs(value)).toThrow() },
  )

  it('rejects non-integers and unrepresentable numbers without coercion', () => {
    expect(parseIndex(0, 'index')).toBe(0)
    expect(() => parseIndex(1.5, 'index')).toThrow()
    expect(() => parseIndex(Number.MAX_SAFE_INTEGER + 1, 'index')).toThrow()
    expect(() => parseNumber(undefined, 'number')).toThrow()
    expect(() => parsePositive(0, 'beats')).toThrow()
    expect(parsePositive(0.25, 'beats')).toBe(0.25)
  })

  it('validates objects, strings, and synchronization mode', () => {
    for (const value of [[], null, 10]) expect(() => parseRecord(value, 'record')).toThrow()
    expect(parseRecord({ a: 1 }, 'record')).toEqual({ a: 1 })
    expect(parseString('', 'cue', true)).toBe('')
    expect(() => parseString('  ', 'title')).toThrow()
    expect(() => parseString(10, 'title')).toThrow()
    expect(parseSyncMode('manual')).toBe('manual')
    expect(() => parseSyncMode('audio')).toThrow()
  })

  it('provides independent, deeply frozen default presets and brand data', () => {
    const defaults = createDefaultPresets()
    expect(defaults.bpm).toEqual({ bpm: 120, beatsPerCue: 4, countdownBeats: 0, startOffsetMs: 0 })
    expect(defaults.time.durationMs).toBe(4_000)
    expect(defaults.manual.startCueIndex).toBe(0)
    expect(Object.isFrozen(defaults)).toBe(true)
    expect(Object.isFrozen(defaults.bpm)).toBe(true)
    expect(BRAND.tagline).toBe('In sight. In sync.')
    expect(Object.isFrozen(BRAND.palette)).toBe(true)
  })

  it('validates every mode rather than discarding inactive settings', () => {
    const defaults = createDefaultPresets()
    expect(parseSyncPresets(defaults)).toEqual(defaults)
    expect(() => parseBpmPreset({ ...defaults.bpm, beatsPerCue: 0 })).toThrow()
    expect(() => parseBpmPreset({ ...defaults.bpm, countdownBeats: -1 })).toThrow()
    expect(() => parseTimePreset({ ...defaults.time, countdownMs: -1 })).toThrow()
    expect(() => parseTimePreset({ ...defaults.time, startOffsetMs: Infinity })).toThrow()
    expect(() => parseManualPreset({ ...defaults.manual, startCueIndex: 0.5 })).toThrow()
    expect(() => parseSyncPresets({ ...defaults, manual: null })).toThrow()
  })
})

describe('dial ordering', () => {
  it('contains every integer BPM exactly once', () => {
    expect(STANDARD_BPM_VALUES).toHaveLength(300)
    expect(STANDARD_BPM_VALUES[0]).toBe(1)
    expect(STANDARD_BPM_VALUES.at(-1)).toBe(300)
    expect(new Set(STANDARD_BPM_VALUES).size).toBe(300)
  })

  it('contains ordered seconds then whole minutes without duplicated 60 seconds', () => {
    expect(STANDARD_DURATION_VALUES_MS).toHaveLength(69)
    expect(STANDARD_DURATION_VALUES_MS.slice(0, 59)).toEqual(
      Array.from({ length: 59 }, (_, index) => (index + 1) * 1000),
    )
    expect(STANDARD_DURATION_VALUES_MS.slice(59)).toEqual(
      Array.from({ length: 10 }, (_, index) => (index + 1) * 60_000),
    )
    expect(new Set(STANDARD_DURATION_VALUES_MS).size).toBe(69)
  })

  it('does not wrap and only moves custom values after explicit navigation', () => {
    expect(stepBpm(1, 'previous')).toBe(1)
    expect(stepBpm(300, 'next')).toBe(300)
    expect(stepBpm(120.5, 'previous')).toBe(120)
    expect(stepBpm(120.5, 'next')).toBe(121)
    expect(stepDurationMs(1000, 'previous')).toBe(1000)
    expect(stepDurationMs(MAX_DURATION_MS, 'next')).toBe(MAX_DURATION_MS)
    expect(stepDurationMs(59_000, 'next')).toBe(60_000)
    expect(stepDurationMs(60_000, 'previous')).toBe(59_000)
    expect(stepDurationMs(60_000, 'next')).toBe(120_000)
    expect(stepDurationMs(1250, 'previous')).toBe(1000)
    expect(stepDurationMs(1250, 'next')).toBe(2000)
    expect(() => stepBpm(120, 'bad' as never)).toThrow()
    expect(Object.isFrozen(STANDARD_DURATION_VALUES_MS)).toBe(true)
  })
})

describe('cue and document contracts', () => {
  const cue = { id: 'cue-1', position: 0, text: '' }
  const document = () => ({
    id: 'script-1', ownerId: 'user-1', folderId: null,
    title: 'Rehearsal', description: '', favourite: false,
    defaultMode: 'bpm', presets: createDefaultPresets(), display: createDefaultDisplay(),
    cues: [cue], version: 0, createdAt: '2026-12-06T00:00:00Z',
    updatedAt: '2026-12-06T00:00:00+00:00', lastPerformedAt: null,
  })

  it('preserves blank cues, fractional beats and decimal milliseconds', () => {
    expect(parseCue(cue).text).toBe('')
    expect(parseCue(cue).beatOverride).toBeNull()
    expect(parseCue({ ...cue, beatOverride: 0.5, durationOverrideMs: 1234.5 })).toMatchObject({
      beatOverride: 0.5, durationOverrideMs: 1234.5,
    })
    expect(() => parseCue({ ...cue, beatOverride: -1 })).toThrow()
    expect(() => parseCue({ ...cue, durationOverrideMs: 10 })).toThrow()
  })

  it('copies/sorts cues and rejects duplicate IDs or positions', () => {
    const input = [{ ...cue, id: 'second', position: 9 }, cue]
    const result = parseCues(input)
    expect(result.map(line => line.id)).toEqual(['cue-1', 'second'])
    expect(input[0]?.id).toBe('second')
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result[0])).toBe(true)
    expect(() => parseCues(null)).toThrow()
    expect(() => parseCues([cue, { ...cue, position: 1 }])).toThrow()
    expect(() => parseCues([cue, { ...cue, id: 'different' }])).toThrow()
  })

  it('rejects sparse cue arrays with a validation error, not an internal TypeError', () => {
    const sparse = Array.from({ length: 2 }, () => cue)
    delete sparse[0]
    expect(() => parseCues(sparse)).toThrow(ValidationError)
  })

  it('parses all document fields and strips unknown fields', () => {
    const result = parseScript({ ...document(), secret: 'not-part-of-the-contract' })
    expect(result).not.toHaveProperty('secret')
    expect(result.cues[0]?.text).toBe('')
    expect(Object.isFrozen(result)).toBe(true)
    expect(parseScript({
      ...document(), folderId: 'folder-1', lastPerformedAt: '2026-12-06T00:00:00Z',
    }).folderId).toBe('folder-1')
  })

  it('preserves song/speech classification and defaults missing legacy metadata to speech', () => {
    expect(parseScript(document()).textType).toBe('speech')
    for (const textType of ['song', 'speech']) {
      const result = parseScript({ ...document(), textType })
      expect(result.textType).toBe(textType)
      expect(parseScript(JSON.parse(JSON.stringify(result))).textType).toBe(textType)
      expect(result.presets).toEqual(document().presets)
    }
    for (const textType of [null, '', 'text', 'timed-text', 'lyrics', 'Song', false, 1, {}, []]) {
      expect(() => parseScript({ ...document(), textType })).toThrow(ValidationError)
    }
  })

  it('rejects invalid timestamps, required strings and display settings', () => {
    expect(() => parseScript({ ...document(), updatedAt: 'yesterday' })).toThrow()
    expect(() => parseScript({ ...document(), updatedAt: '2026-12-06T00:00:00' })).toThrow()
    expect(() => parseScript({ ...document(), updatedAt: '2026-99-99T00:00:00Z' })).toThrow()
    expect(() => parseScript({ ...document(), title: '' })).toThrow()
    expect(() => parseScript({ ...document(), favourite: 'yes' })).toThrow()
    expect(() => parseDisplayPreferences({ ...createDefaultDisplay(), layout: 'unknown' })).toThrow()
    expect(() => parseDisplayPreferences({ ...createDefaultDisplay(), showTiming: null })).toThrow()
    expect(() => parseDisplayPreferences({ ...createDefaultDisplay(), textColour: 'red' })).toThrow()
  })

  it.each([
    '2026-02-29T00:00:00Z',
    '1900-02-29T00:00:00Z',
    '2026-04-31T00:00:00Z',
    '2026-12-06T24:00:00Z',
    '2026-12-06T23:60:00Z',
    '2026-12-06T23:59:60Z',
    '2026-12-06T00:00:00+24:00',
    '2026-12-06T00:00:00+00:60',
  ])('rejects invalid calendar or clock components in %s', updatedAt => {
    expect(() => parseScript({ ...document(), updatedAt })).toThrow(ValidationError)
  })

  it.each([
    '2024-02-29T23:59:59.123456Z',
    '2000-02-29T12:00:00+05:30',
    '2026-12-06T00:00:00-07:00',
  ])('preserves valid leap dates, fractional seconds and offsets in %s', updatedAt => {
    expect(parseScript({ ...document(), updatedAt }).updatedAt).toBe(updatedAt)
  })
})
