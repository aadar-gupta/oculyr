import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthController } from '../src/auth-controller.js'
import type { AuthPort, AuthSession } from '../src/auth-controller.js'
import { cloudConfig, safeDestination } from '../src/auth-config.js'
import { SessionStorage } from '../src/session-storage.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())
const actor = '00000000-0000-4000-8000-000000000001'
function fixture() {
  let listener: (event: string, session: AuthSession | null) => void = () => {}
  const port = {
    getSession: vi.fn(async () => ({ data: { session: null as AuthSession | null }, error: null as unknown })),
    getUser: vi.fn(async () => ({ data: { user: { id: actor, email: 'local@example.invalid', email_confirmed_at: '2026-12-06T00:00:00Z' } }, error: null as unknown })),
    onAuthStateChange: vi.fn((callback: typeof listener) => { listener = callback; return { data: { subscription: { unsubscribe: vi.fn() } } } }),
  } satisfies AuthPort
  const controller = new AuthController(port)
  controller.start()
  const session: AuthSession = { access_token: 'local-fixture-only', user: { id: actor } }
  return { port, controller, event: (event: string, value: AuthSession | null = session) => listener(event,value), session }
}
describe('verified authentication lifecycle', () => {
  it('does not release a refreshed token to data clients until its identity is server-verified', async () => {
    const { controller, port, event, session } = fixture()
    event('SIGNED_IN'); await vi.advanceTimersByTimeAsync(1)
    const epoch = controller.getSnapshot().epoch
    let release: (value: Awaited<ReturnType<typeof port.getUser>>) => void = () => {}
    port.getUser.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    event('TOKEN_REFRESHED',{ ...session, access_token: 'rotated-local-fixture' })
    await vi.advanceTimersByTimeAsync(1)
    await expect(controller.tokenFor(actor,epoch)).resolves.toBe('local-fixture-only')
    release({ data: { user: { id: actor, email: '', email_confirmed_at: 'yes' } }, error: null })
    await vi.advanceTimersByTimeAsync(1)
    await expect(controller.tokenFor(actor,epoch)).resolves.toBe('rotated-local-fixture')
    controller.stop()
  })
  it('blocks access until verification and binds tokens to account generation', async () => {
    const { controller, event } = fixture()
    const notify = vi.fn(); const stop = controller.subscribe(notify)
    event('SIGNED_IN')
    expect(controller.getSnapshot().checking).toBe(true)
    await expect(controller.tokenFor(actor,controller.getSnapshot().epoch)).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().user!.id).toBe(actor)
    const epoch = controller.getSnapshot().epoch
    await expect(controller.tokenFor(actor,epoch)).resolves.toBe('local-fixture-only')
    await expect(controller.tokenFor('other',epoch)).rejects.toThrow()
    event('TOKEN_REFRESHED')
    await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().epoch).toBe(epoch)
    event('SIGNED_OUT',null)
    expect(controller.getSnapshot().user).toBeNull()
    await expect(controller.tokenFor(actor,epoch)).rejects.toThrow()
    expect(notify).toHaveBeenCalled(); stop(); controller.stop()
  })
  it('ignores late verification after logout and rejects mismatched users', async () => {
    const { controller, port, event } = fixture()
    let release: (value: Awaited<ReturnType<typeof port.getUser>>) => void = () => {}
    port.getUser.mockImplementationOnce(() => new Promise(resolve => { release = resolve }))
    event('SIGNED_IN'); await vi.advanceTimersByTimeAsync(1)
    event('SIGNED_OUT',null)
    release({ data: { user: { id: actor, email: '', email_confirmed_at: 'yes' } }, error: null })
    await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().user).toBeNull()
    port.getUser.mockResolvedValueOnce({ data: { user: { id: 'wrong', email: '', email_confirmed_at: 'yes' } }, error: null })
    event('SIGNED_IN'); await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().user).toBeNull()
    controller.stop()
  })
  it('handles recovery, initial sessions and verification failures without exposing SDK responses', async () => {
    const { controller, port, event, session } = fixture()
    await vi.advanceTimersByTimeAsync(1)
    event('PASSWORD_RECOVERY'); await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().recovery).toBe(true)
    controller.finishRecovery(); controller.recovery()
    expect(controller.getSnapshot().recovery).toBe(true)
    port.getUser.mockRejectedValueOnce(new Error('Network'))
    event('SIGNED_IN'); await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().message).toContain('recheck is unavailable')
    expect(controller.getSnapshot().user!.id).toBe(actor)
    port.getUser.mockResolvedValueOnce({ data: { user: { id: actor, email: '', email_confirmed_at: '' } }, error: { status: 401 } })
    event('TOKEN_REFRESHED'); await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().user).toBeNull()
    controller.stop()
    port.getSession.mockResolvedValue({ data: { session }, error: null })
    controller.start(); await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().user!.id).toBe(actor)
    controller.stop()
  })
  it('rejects invalid saved sessions and unconfirmed email identities', async () => {
    const { controller, port, event } = fixture()
    await vi.advanceTimersByTimeAsync(1)
    port.getUser.mockResolvedValueOnce({ data: { user: { id: actor, email: '', email_confirmed_at: '' } }, error: null })
    event('SIGNED_IN'); await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().user).toBeNull()
    controller.stop()
    port.getSession.mockResolvedValueOnce({ data: { session: null }, error: new Error('Denied') })
    controller.start(); await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().message).toContain('could not be loaded')
    controller.stop()
    port.getSession.mockRejectedValueOnce(new Error('Denied'))
    controller.start(); await vi.advanceTimersByTimeAsync(1)
    expect(controller.getSnapshot().message).toContain('storage is unavailable')
    controller.stop()
  })
})

describe('browser configuration and session storage', () => {
  it('accepts only public configuration and safe callback destinations', () => {
    expect(cloudConfig(undefined,undefined).kind).toBe('unconfigured')
    expect(cloudConfig('https://project.supabase.co','sb_publishable_example').kind).toBe('configured')
    expect(cloudConfig('http://127.0.0.1:55321','sb_publishable_example').kind).toBe('configured')
    const anon = `header.${btoa(JSON.stringify({ role: 'anon' }))}.signature`
    expect(cloudConfig('http://localhost:55321',anon).kind).toBe('configured')
    for (const [url,key] of [['https://project.supabase.co','sb_secret_not_public'],['http://remote.invalid','sb_publishable_example'],
      ['https://name:pass@project.supabase.co','sb_publishable_example'],['https://project.supabase.co/path','sb_publishable_example'],
      ['https://project.supabase.co','x.not-base64.x'],['https://project.supabase.co',`x.${btoa('{"role":"service_role"}')}.x`],
      ['https://project.supabase.co',undefined],['bad','key']]) expect(cloudConfig(url,key).kind).toBe('invalid')
    for (const value of ['//evil.invalid','https://evil.invalid','/auth/sign-in','/../external']) expect(safeDestination(value)).toBe('/library')
    expect(safeDestination('/settings')).toBe('/settings')
    expect(safeDestination(`/scripts/${actor}`)).toBe(`/scripts/${actor}`)
    expect(safeDestination('/auth/update-password',true)).toBe('/auth/update-password')
  })
  it('handles denied session storage in memory and never clears unrelated local writing', () => {
    const data: Record<string,string> = { writing: 'untouched' }
    const backing = { getItem: (key: string) => data[key] ?? null, setItem: (key: string,value: string) => { data[key] = value },
      removeItem: (key: string) => { delete data[key] } } as Storage
    const store = new SessionStorage('account:',() => backing)
    store.setItem('account:key','fixture')
    expect(store.getItem('account:key')).toBe('fixture')
    expect(store.getItem('writing')).toBeNull()
    store.setItem('writing','blocked'); store.removeItem('writing')
    store.removeItem('account:key')
    expect(store.getItem('account:key')).toBeNull()
    store.clear()
    expect(data.writing).toBe('untouched')
    const denied = new SessionStorage('account:',() => { throw new Error('Denied') })
    const listener = vi.fn(); const stop = denied.subscribe(listener)
    denied.setItem('account:key','memory fixture')
    expect(denied.getItem('account:key')).toBe('memory fixture')
    denied.removeItem('account:key'); denied.clear()
    expect(denied.getItem('account:key')).toBeNull()
    expect(denied.getSnapshot()).toBe(true)
    expect(listener).toHaveBeenCalled(); stop()
    const partial = new SessionStorage('account:',() => ({ ...backing, setItem: () => { throw new Error('Quota') } }))
    partial.setItem('account:key','memory only')
    expect(partial.getItem('account:key')).toBe('memory only')
  })
})
