import { describe, expect, it } from 'vitest'
import { createDefaultPresets, GUEST_CAPABILITY_PREFIX, GUEST_RETENTION_MS, parseGuestText } from '../src/index.js'

const cue = (text = 'Guest fixture') => ({ id: '11111111-1111-4111-8111-111111111111', position: 0, text, beatOverride: null, durationOverrideMs: null })
const draft = () => ({ title: 'Guest fixture', description: '', textType: 'speech', defaultMode: 'manual', presets: createDefaultPresets(), cues: [cue()] })
describe('strict guest-content contract', () => {
  it('preserves complete writing, fractional presets, pauses and Unicode code points', () => {
    const value = draft()
    value.cues = [cue('😀'.repeat(80)), { ...cue('  '), id: '22222222-2222-4222-8222-222222222222', position: 1 }]
    const parsed = parseGuestText(value)
    expect(parsed.cues.map(c => c.text)).toEqual(['😀'.repeat(80), '  '])
    expect(Object.isFrozen(parsed)).toBe(true)
    expect(GUEST_CAPABILITY_PREFIX).toBe('oculyr_guest_v1_')
    expect(GUEST_RETENTION_MS).toBe(604800000)
    expect(parseGuestText({ ...value, textType: 'song', defaultMode: 'bpm',
      presets: { ...value.presets, bpm: { ...value.presets.bpm, beatsPerCue: 0.5 }, time: { ...value.presets.time, durationMs: 1234.5 } },
    }).presets.time.durationMs).toBe(1234.5)
  })
  it('rejects ownership, saved-record and unknown fields at every level', () => {
    for (const value of [
      null, [], { ...draft(), ownerId: 'not-an-owner' }, { ...draft(), version: 1 },
      { ...draft(), display: {} }, { ...draft(), presets: { ...createDefaultPresets(), extra: 1 } },
      { ...draft(), presets: { ...createDefaultPresets(), bpm: { ...createDefaultPresets().bpm, extra: 1 } } },
      { ...draft(), presets: { ...createDefaultPresets(), time: { ...createDefaultPresets().time, extra: 1 } } },
      { ...draft(), presets: { ...createDefaultPresets(), manual: { ...createDefaultPresets().manual, extra: 1 } } },
      { ...draft(), cues: [{ ...cue(), owner_id: 'not-an-owner' }] },
    ]) expect(() => parseGuestText(value)).toThrow()
  })
  it('rejects malformed writing, ordering, duplicates and unavailable modes', () => {
    for (const value of [
      { ...draft(), title: '' }, { ...draft(), title: 'x'.repeat(201) }, { ...draft(), description: 'x'.repeat(4001) },
      { ...draft(), cues: [cue('😀'.repeat(81))] }, { ...draft(), cues: [cue('e\u0301'.repeat(41))] },
      { ...draft(), cues: [cue('\0')] }, { ...draft(), cues: [cue('\ud800')] },
      { ...draft(), cues: null }, { ...draft(), cues: [] }, { ...draft(), cues: Array(5001).fill(cue()) },
      { ...draft(), cues: [{ ...cue(), id: 'bad' }] }, { ...draft(), cues: [{ ...cue(), position: 1 }] },
      { ...draft(), cues: [cue(), { ...cue(), position: 1 }] },
      { ...draft(), defaultMode: 'bpm' }, { ...draft(), textType: 'song', defaultMode: 'time' },
      { ...draft(), textType: 'other' }, { ...draft(), presets: { ...createDefaultPresets(), bpm: { ...createDefaultPresets().bpm, bpm: 90.5 } } },
      { ...draft(), cues: [{ ...cue(), beatOverride: -1 }] },
    ]) expect(() => parseGuestText(value)).toThrow()
  })
})
