import { parseIndex, parseSportsFocusList, parseSportsPreferences } from '@oculyr/shared-types'
import type { SportsFocus, SportsPreferences } from '@oculyr/shared-types'
import { uuid } from './mapping.js'
import { RepositoryError } from './transport.js'
import type { UserTransport } from './transport.js'

/** Account JWT transport only. No device authority is introduced by this repository. */
export class SportsPreferencesRepository {
  readonly owner: string
  constructor(readonly transport: UserTransport, owner: string) {
    this.owner = uuid(owner).toLowerCase()
  }
  #read(value: unknown, signal: AbortSignal): SportsPreferences {
    signal.throwIfAborted()
    const result = parseSportsPreferences(value)
    if (result.ownerId !== this.owner) throw new RepositoryError('auth', 'Unexpected sports preferences owner.')
    return result
  }
  async load(signal: AbortSignal): Promise<SportsPreferences> {
    signal.throwIfAborted()
    return this.#read(await this.transport.rpc('get_sports_preferences', {}, signal), signal)
  }
  async save(focus: readonly SportsFocus[], expectedVersion: number, signal: AbortSignal): Promise<SportsPreferences> {
    signal.throwIfAborted()
    const captured = parseSportsFocusList(focus)
    const version = parseIndex(expectedVersion, 'sports.version')
    if (version === Number.MAX_SAFE_INTEGER) throw new RepositoryError('conflict', 'Sports preference version exhausted.')
    const result = this.#read(await this.transport.rpc('save_sports_preferences', {
      p_expected_version: version, p_focus: captured,
    }, signal), signal)
    if (result.version !== version + 1 || JSON.stringify(result.focus) !== JSON.stringify(captured)) {
      throw new RepositoryError('backend', 'Invalid sports preference acknowledgement. Reload before saving again.')
    }
    // Never replay an uncertain write or infer success from an optimistic local value.
    return result
  }
}
