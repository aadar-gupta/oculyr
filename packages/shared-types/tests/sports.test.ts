import { describe, expect, it } from 'vitest'
import {
  MAX_SPORTS_FOCUS, parseSportsFocus, parseSportsFocusList, parseSportsPreferences,
  setSportsFocus, SPORTS_PRIORITY,
} from '../src/index.js'
import type { SportsFocus } from '../src/index.js'

const team = { sport: 'cricket', provider: 'cricketdata', kind: 'team', id: 'abc-123' } as const
const ownerId = '11111111-1111-4111-8111-111111111111'
const prefs = { schemaVersion: 1, ownerId, version: 0, focus: [] }

describe('sports preference contracts', () => {
  it('keeps the requested sport priority and tennis player distinction', () => {
    expect(SPORTS_PRIORITY).toEqual(['cricket', 'soccer', 'nba', 'tennis'])
    for (const sport of SPORTS_PRIORITY) {
      expect(parseSportsFocus({ ...team, sport, kind: sport === 'tennis' ? 'player' : 'team' }).sport).toBe(sport)
    }
  })
  it('preserves opaque case-sensitive IDs and namespaces each provider and sport', () => {
    const values = [team, { ...team, id: 'ABC:1.2_3' }, { ...team, provider: 'other' }, { ...team, sport: 'soccer' }]
    expect(parseSportsFocusList(values)).toEqual(values)
    expect(parseSportsFocusList([{ ...team, provider: 'a', id: 'b' }, { ...team, provider: 'b', id: 'a' }])).toHaveLength(2)
  })
  it.each([
    null, [], 'team', {}, { ...team, extra: true }, { ...team, sport: 'hockey' },
    { ...team, sport: null }, { ...team, kind: 'player' }, { ...team, sport: 'tennis' },
    { ...team, provider: '' }, { ...team, provider: 12 }, { ...team, provider: '-a' },
    { ...team, provider: 'UPPER' }, { ...team, provider: 'a\n' }, { ...team, provider: 'x'.repeat(49) },
    { ...team, id: '' }, { ...team, id: 1 }, { ...team, id: ' a' }, { ...team, id: '-a' },
    { ...team, id: 'a/b' }, { ...team, id: 'é' }, { ...team, id: 'a\n' }, { ...team, id: 'x'.repeat(129) },
  ])('rejects malformed, oversized or mismatched identities: %j', value => {
    expect(() => parseSportsFocus(value)).toThrow()
  })
  it('accepts exact identity bounds without trimming or coercion', () => {
    const value = { ...team, provider: 'a'.repeat(48), id: 'A'.repeat(128) }
    expect(parseSportsFocus(value)).toEqual(value)
  })
  it('rejects duplicates, holes, non-arrays and over-limit lists; accepts empty and full lists', () => {
    const full = Array.from({ length: MAX_SPORTS_FOCUS }, (_, id) => ({ ...team, id: String(id) }))
    expect(parseSportsFocusList(full)).toHaveLength(MAX_SPORTS_FOCUS)
    expect(parseSportsFocusList([])).toEqual([])
    for (const value of [null, {}, [team, team], new Array(1), [...full, { ...team, id: 'extra' }]]) {
      expect(() => parseSportsFocusList(value)).toThrow()
    }
  })
  it('snapshots and freezes input rather than retaining a mutable draft', () => {
    const input = [{ ...team, id: String(team.id) }]
    const result = parseSportsFocusList(input)
    input[0]!.id = 'changed'
    expect(result[0]!.id).toBe(team.id)
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result[0])).toBe(true)
  })
  it('sets a checked state idempotently and removes only the exact identity', () => {
    const other = { ...team, provider: 'other' }
    const selected = setSportsFocus([], team, true)
    expect(setSportsFocus(selected, team, true)).toEqual(selected)
    expect(setSportsFocus([team, other], team, false)).toEqual([other])
    expect(setSportsFocus([], team, false)).toEqual([])
    expect(() => setSportsFocus([], team, 'true' as unknown as boolean)).toThrow()
    const full = Array.from({ length: MAX_SPORTS_FOCUS }, (_, id) => ({ ...team, id: String(id) }))
    expect(() => setSportsFocus(full, team, true)).toThrow()
    expect(setSportsFocus(full, full[0]!, true)).toHaveLength(MAX_SPORTS_FOCUS)
    expect(() => setSportsFocus([], { ...team, kind: 'player' } as SportsFocus, true)).toThrow()
  })
  it('parses immutable, explicitly versioned account preferences', () => {
    expect(parseSportsPreferences(prefs)).toEqual(prefs)
    expect(Object.isFrozen(parseSportsPreferences(prefs))).toBe(true)
    expect(parseSportsPreferences({ ...prefs, version: Number.MAX_SAFE_INTEGER }).version).toBe(Number.MAX_SAFE_INTEGER)
  })
  it.each([
    null, {}, { ...prefs, schemaVersion: 2 }, { ...prefs, schemaVersion: '1' },
    { ...prefs, ownerId: null }, { ...prefs, ownerId: 'owner' }, { ...prefs, ownerId: ownerId + '\n' },
    { ...prefs, version: -1 }, { ...prefs, version: 0.5 }, { ...prefs, version: NaN },
    { ...prefs, version: Infinity }, { ...prefs, version: Number.MAX_SAFE_INTEGER + 1 },
    { ...prefs, version: '0' }, { ...prefs, theme: 'dark' }, { ...prefs, focus: null },
  ])('rejects invalid preference envelopes: %j', value => {
    expect(() => parseSportsPreferences(value)).toThrow()
  })
})
