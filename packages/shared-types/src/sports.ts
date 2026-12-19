import { parseIndex, parseRecord, ValidationError } from './validation.js'

export const SPORTS_PRIORITY = Object.freeze(['cricket', 'soccer', 'nba', 'tennis'] as const)
export const MAX_SPORTS_FOCUS = 100
export const MAX_SPORTS_PROVIDER_LENGTH = 48
export const MAX_SPORTS_ENTITY_ID_LENGTH = 128
export type Sport = typeof SPORTS_PRIORITY[number]

export interface SportsFocus {
  readonly sport: Sport
  readonly provider: string
  readonly kind: 'team' | 'player'
  readonly id: string
}
export interface SportsPreferences {
  readonly schemaVersion: 1
  readonly ownerId: string
  readonly version: number
  readonly focus: readonly SportsFocus[]
}

function exact(value: unknown, keys: readonly string[]) {
  const row = parseRecord(value, 'sports')
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key))) {
    throw new ValidationError('sports', 'unexpected or missing fields')
  }
  return row
}

export function parseSportsFocus(value: unknown): SportsFocus {
  const row = exact(value, ['sport', 'provider', 'kind', 'id'])
  if (!SPORTS_PRIORITY.includes(row.sport as Sport)) throw new ValidationError('sport', 'unsupported sport')
  const kind = row.sport === 'tennis' ? 'player' : 'team'
  if (row.kind !== kind) {
    throw new ValidationError('kind', 'tennis follows players; other sports follow teams')
  }
  if (typeof row.provider !== 'string' || row.provider.length > MAX_SPORTS_PROVIDER_LENGTH
    || !/^[a-z]/.test(row.provider) || /[^a-z0-9-]/.test(row.provider)) {
    throw new ValidationError('provider', 'expected a bounded lowercase provider identifier')
  }
  if (typeof row.id !== 'string' || row.id.length > MAX_SPORTS_ENTITY_ID_LENGTH
    || !/^[A-Za-z0-9]/.test(row.id) || /[^A-Za-z0-9._:-]/.test(row.id)) {
    throw new ValidationError('id', 'expected a bounded provider entity identifier')
  }
  return Object.freeze({ sport: row.sport as Sport, provider: row.provider, kind, id: row.id })
}

function identity(value: SportsFocus): string {
  return JSON.stringify([value.sport, value.provider, value.kind, value.id])
}

export function parseSportsFocusList(value: unknown): readonly SportsFocus[] {
  if (!Array.isArray(value) || value.length > MAX_SPORTS_FOCUS) {
    throw new ValidationError('focus', `expected at most ${MAX_SPORTS_FOCUS} selections`)
  }
  const result = Array.from(value, parseSportsFocus)
  if (new Set(result.map(identity)).size !== result.length) throw new ValidationError('focus', 'duplicate selection')
  return Object.freeze(result)
}

/** Explicit checked state makes duplicate selection events idempotent. */
export function setSportsFocus(focus: readonly SportsFocus[], item: SportsFocus, checked: boolean): readonly SportsFocus[] {
  const current = parseSportsFocusList(focus)
  const selection = parseSportsFocus(item)
  if (typeof checked !== 'boolean') throw new ValidationError('checked', 'expected a boolean')
  const key = identity(selection)
  const exists = current.some(value => identity(value) === key)
  return parseSportsFocusList(checked
    ? exists ? current : [...current, selection]
    : current.filter(value => identity(value) !== key))
}

export function parseSportsPreferences(value: unknown): SportsPreferences {
  const row = exact(value, ['schemaVersion', 'ownerId', 'version', 'focus'])
  if (row.schemaVersion !== 1) throw new ValidationError('schemaVersion', 'unsupported sports schema')
  if (typeof row.ownerId !== 'string' || row.ownerId.length !== 36
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.ownerId)) {
    throw new ValidationError('ownerId', 'expected a database owner identifier')
  }
  return Object.freeze({ schemaVersion: 1, ownerId: row.ownerId,
    version: parseIndex(row.version, 'sports.version'), focus: parseSportsFocusList(row.focus) })
}
