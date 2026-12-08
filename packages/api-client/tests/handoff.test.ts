import { afterEach, describe, expect, it, vi } from 'vitest'
import { HandoffAccountClient, HandoffClient, handoffQrPayload, readHandoffQrPayload } from '../src/handoff.js'
import { document, id, lines, owner, row } from './fixtures.js'

const token = (sub = owner) => 'e30.' + btoa(JSON.stringify({ sub, role: 'authenticated' })) + '.signature'
function fixture() {
  let clock = 0
  const ticket = { id: id(60), code: 'ABCDEF23', expiresAt: new Date(Date.now() + 600_000).toISOString(), pollAfterMs: 2000 }
  let handler = (path: string, body: Record<string, unknown>): Response | Promise<Response> => {
    if (path.endsWith('/lookup')) return Response.json(ticket)
    if (path.endsWith('/attach')) return Response.json({ ...ticket, scriptId: body.scriptId, version: body.expectedVersion })
    if (path.endsWith('/poll')) return Response.json({ ...ticket, status: 'ready' })
    if (path.endsWith('/cancel')) return Response.json({ status: 'cancelled' })
    if (path.endsWith('/consume')) return Response.json({ requestId: ticket.id, script: row(), cues: lines() })
    return Response.json(ticket)
  }
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => handler(new URL(String(input)).pathname,
    typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : {}))
  const options = { projectUrl: 'https://project.example.invalid', publishableKey: 'sb_publishable_' + 'p'.repeat(20), fetch }
  return { ticket, fetch, options, client: new HandoffClient(options, () => clock), setClock: (value: number) => { clock = value },
    handle: (next: typeof handler) => { handler = next }, account: (getter: () => string | null | Promise<string | null> = () => token()) =>
      new HandoffAccountClient(options, owner, getter) }
}
afterEach(() => vi.useRealTimers())
describe('single-text handoff clients', () => {
  it('does not retry uncertain creation or a code collision', async () => {
    for (const collision of [false, true]) {
      const m = fixture()
      m.handle(() => { if (collision) return new Response(null, { status: 409 }); throw new Error('Lost reply') })
      await expect(m.client.start()).rejects.toMatchObject({ kind: collision ? 'conflict' : 'network' })
      expect(m.fetch).toHaveBeenCalledTimes(1)
    }
  })
  it('reads nine-character tickets and sends normalized leading-digit codes without widening QR parsing', async () => {
    const m = fixture(); m.ticket.code = '2bc-def-gh3'
    const pending = await m.client.start()
    expect(pending.ticket.code).toBe('2BCDEFGH3')
    await m.account().lookup('2bc def gh3')
    expect(JSON.parse(m.fetch.mock.calls.at(-1)![1]!.body as string)).toEqual({ code: '2BCDEFGH3' })
    expect(() => handoffQrPayload(pending.ticket)).toThrow()
    expect(() => readHandoffQrPayload(`oculyr-session:1:${m.ticket.id}:2BCDEFGH3`)).toThrow()
    for (const code of ['ABCDEFGHI', '234567892', 'IO01ABCDE']) {
      m.ticket.code = code
      await expect(m.client.start()).rejects.toMatchObject({ kind: 'protocol' })
    }
  })
  it('reconciles lost writes through explicit metadata reads without replay or false cancellation', async () => {
    const m = fixture(); const account = m.account()
    m.handle(() => { throw new Error('Lost reply') })
    await expect(account.attach(m.ticket, m.ticket.code, id(10), 1)).rejects.toMatchObject({ kind: 'network' })
    for (const state of ['ready', 'consumed', 'cancelled', 'expired']) {
      m.handle(() => Response.json({ ...m.ticket, state, snapshot: 'must not escape' }))
      expect(await account.status(m.ticket.id)).toEqual({ id: m.ticket.id, expiresAt: m.ticket.expiresAt, state })
      expect(m.fetch.mock.calls.at(-1)![0]).toContain(`/handoffs/${m.ticket.id}/status`)
      expect(JSON.parse(m.fetch.mock.calls.at(-1)![1]!.body as string)).toEqual({})
    }
    expect(m.fetch.mock.calls.filter(([url]) => String(url).endsWith('/attach'))).toHaveLength(1)
    for (const value of [{ ...m.ticket, state: 'waiting' }, { ...m.ticket, id: id(99), state: 'ready' },
      { ...m.ticket, expiresAt: 'bad', state: 'ready' }]) {
      m.handle(() => Response.json(value))
      await expect(account.status(m.ticket.id)).rejects.toMatchObject({ kind: 'protocol' })
    }
    await expect(account.status('bad')).rejects.toMatchObject({ kind: 'invalid' })
    await expect(m.account(() => token(id(2))).status(m.ticket.id)).rejects.toMatchObject({ kind: 'auth' })
    account.close()
    await expect(account.status(m.ticket.id)).rejects.toMatchObject({ kind: 'cancelled' })
  })
  it('rejects poll and attach expiry metadata inconsistent with the original ticket or review', async () => {
    const m = fixture(); const pending = await m.client.start(); const account = m.account()
    await account.lookup(m.ticket.code)
    m.handle(() => Response.json({ ...m.ticket, expiresAt: new Date(Date.now() + 900_000).toISOString(),
      status: 'ready', scriptId: id(10), version: 1 }))
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'protocol' })
    await expect(m.account().attach(m.ticket, m.ticket.code, id(10), 1)).rejects.toMatchObject({ kind: 'protocol' })
    m.handle(() => Response.json({ ...m.ticket, expiresAt: new Date(Date.now() + 900_000).toISOString(), state: 'consumed' }))
    await expect(account.status(m.ticket.id)).rejects.toMatchObject({ kind: 'protocol' })
    const count = m.fetch.mock.calls.length
    await expect(account.attach({ ...m.ticket, expiresAt: 'bad' }, m.ticket.code, id(10), 1)).rejects.toMatchObject({ kind: 'invalid' })
    expect(m.fetch.mock.calls).toHaveLength(count)
  })
  it('uses public QR locators without treating arbitrary URLs or ids as authorization', () => {
    const { ticket } = fixture()
    expect(readHandoffQrPayload(handoffQrPayload(ticket))).toEqual({ id: ticket.id, code: ticket.code })
    for (const value of ['https://other.invalid', `oculyr-session:2:${ticket.id}:${ticket.code}`,
      'oculyr-session:1:invalid:ABCDEF23', `oculyr-session:1:${ticket.id}:IO01ABCD`, `oculyr-session:1:${ticket.id}:ABCDEF23:extra`]) {
      expect(() => readHandoffQrPayload(value)).toThrow()
    }
    expect(() => handoffQrPayload({ id: 'bad', code: ticket.code })).toThrow()
  })
  it('binds account attachment to the reviewed request, script and version without sending content or owner fields', async () => {
    const m = fixture(); const account = m.account(async () => token())
    const candidate = await account.lookup('abcd-ef23')
    const receipt = await account.attach(candidate, 'ABCDEF23', id(10), 1)
    expect(receipt).toMatchObject({ id: m.ticket.id, scriptId: id(10), version: 1 })
    const sent = JSON.parse(m.fetch.mock.calls.at(-1)![1]!.body as string) as Record<string, unknown>
    expect(Object.keys(sent).sort()).toEqual(['code', 'expectedVersion', 'id', 'scriptId'])
    await account.cancel(receipt.id)
    account.close()
    await expect(account.lookup('ABCDEF23')).rejects.toMatchObject({ kind: 'cancelled' })
    await expect(m.account(() => token(id(2))).lookup('ABCDEF23')).rejects.toMatchObject({ kind: 'auth' })
    await expect(m.account(() => null).lookup('ABCDEF23')).rejects.toMatchObject({ kind: 'auth' })
    await expect(m.account().lookup('invalid')).rejects.toMatchObject({ kind: 'invalid' })
    await expect(m.account().attach(candidate, 'ABCDEF23', id(10), -1)).rejects.toMatchObject({ kind: 'invalid' })
    await expect(m.account().cancel('bad')).rejects.toMatchObject({ kind: 'invalid' })
  })
  it('rejects mismatched or malformed account acknowledgments', async () => {
    const m = fixture(); const account = m.account()
    for (const response of [{ ...m.ticket, id: id(99), scriptId: id(10), version: 1 },
      { ...m.ticket, scriptId: id(99), version: 1 }, { ...m.ticket, scriptId: id(10), version: 2 }]) {
      m.handle(() => Response.json(response))
      await expect(account.attach(m.ticket, 'ABCDEF23', id(10), 1)).rejects.toMatchObject({ kind: 'protocol' })
    }
    m.handle(() => Response.json({ status: 'consumed' }))
    await expect(account.cancel(m.ticket.id)).rejects.toMatchObject({ kind: 'protocol' })
    m.handle(() => Response.json({ id: 'bad' }))
    await expect(account.lookup('ABCDEF23')).rejects.toMatchObject({ kind: 'protocol' })
    expect(() => new HandoffAccountClient(m.options, 'bad', () => token())).toThrow()
  })
  it('generates only a proof digest on initiation and delivers one complete memory-only session', async () => {
    const m = fixture(); const pending = await m.client.start()
    const initial = JSON.parse(m.fetch.mock.calls[0]![1]!.body as string) as Record<string, unknown>
    expect(Object.keys(initial)).toEqual(['proofHash'])
    expect(typeof initial.proofHash === 'string' && /^[a-f0-9]{64}$/.test(initial.proofHash)).toBe(true)
    expect(JSON.stringify(pending).includes('proof')).toBe(false)
    expect((await pending.poll()).status).toBe('ready')
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'rate' })
    const session = await pending.consume()
    expect(session.script?.cues[1]!.text).toBe('')
    expect(session.script?.display).toEqual(document().display)
    expect(session.ended).toBe(false)
    expect(JSON.stringify(session).includes('Line')).toBe(false)
    await expect(pending.consume()).rejects.toMatchObject({ kind: 'auth' })
    expect(m.fetch.mock.calls.filter(([url]) => String(url).endsWith('/consume'))).toHaveLength(1)
    session.end(); session.end()
    expect(session.ended).toBe(true)
    expect(session.script).toBeNull()
  })
  it('never replays an uncertain consume or exposes content from an invalid response', async () => {
    for (const response of [null, { requestId: id(99), script: row(), cues: lines() },
      { requestId: id(60), script: row(), cues: null },
      { requestId: id(60), script: row(), cues: Array.from({ length: 5001 }, () => ({})) },
      { requestId: id(60), script: row(), cues: [{ ...lines()[0], owner_id: id(99) }] }]) {
      const m = fixture(); const pending = await m.client.start()
      m.handle(() => { if (response === null) throw new Error('Lost response'); return Response.json(response) })
      await expect(pending.consume()).rejects.toMatchObject({ kind: response === null ? 'network' : 'protocol' })
      await expect(pending.consume()).rejects.toMatchObject({ kind: 'auth' })
      expect(m.fetch.mock.calls.filter(([url]) => String(url).endsWith('/consume'))).toHaveLength(1)
    }
  })
  it('rejects locally expired or closed requests and pre-aborted initiation', async () => {
    const m = fixture(); const pending = await m.client.start()
    m.setClock(600_000)
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'expired' })
    await expect(pending.cancel()).rejects.toMatchObject({ kind: 'auth' })
    const closed = await m.client.start(); closed.close()
    await expect(closed.consume()).rejects.toMatchObject({ kind: 'auth' })
    const controller = new AbortController(); controller.abort()
    await expect(m.client.start(controller.signal)).rejects.toMatchObject({ kind: 'cancelled' })
  })
  it('honors server cooldowns, closes terminal proofs and rejects malformed poll states', async () => {
    for (const kind of [404, 410, 401]) {
      const m = fixture(); const pending = await m.client.start()
      m.handle(() => new Response(null, { status: kind }))
      await expect(pending.poll()).rejects.toBeTruthy()
      await expect(pending.poll()).rejects.toMatchObject({ kind: 'auth' })
    }
    for (const state of [{ status: 'paired', pollAfterMs: 2000 }, { status: 'waiting', pollAfterMs: 1 },
      { status: 'ready', pollAfterMs: 10001 }]) {
      const m = fixture(); const pending = await m.client.start()
      m.handle(() => Response.json({ ...m.ticket, ...state }))
      await expect(pending.poll()).rejects.toMatchObject({ kind: 'protocol' })
    }
    const m = fixture(); const pending = await m.client.start()
    m.handle(() => new Response(null, { status: 429, headers: { 'retry-after': '5' } }))
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'rate', retryAfterMs: 5000 })
    m.setClock(2000)
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'rate', retryAfterMs: 3000 })
    m.setClock(5000); m.handle(() => Response.json({ ...m.ticket, status: 'waiting' }))
    expect((await pending.poll()).status).toBe('waiting')
  })
  it('waits with bounded cancellable intervals and does not retry non-rate failures', async () => {
    vi.useFakeTimers()
    const m = fixture(); const pending = await new HandoffClient(m.options, () => Date.now()).start()
    let calls = 0
    m.handle(() => Response.json({ ...m.ticket, status: ++calls === 1 ? 'waiting' : 'ready' }))
    const ready = pending.waitUntilReady()
    await vi.advanceTimersByTimeAsync(0); expect(calls).toBe(1)
    await vi.advanceTimersByTimeAsync(2000); expect((await ready).status).toBe('ready')
    const abort = new AbortController()
    const waiting = pending.waitUntilReady(abort.signal)
    const cancelled = expect(waiting).rejects.toMatchObject({ kind: 'cancelled' })
    abort.abort(); await cancelled
    m.handle(() => new Response(null, { status: 500 }))
    const failed = expect(pending.waitUntilReady()).rejects.toMatchObject({ kind: 'network' })
    await vi.advanceTimersByTimeAsync(2000); await failed
  })
  it('serializes polls and drops delayed payloads after local close', async () => {
    const m = fixture(); const pending = await m.client.start()
    let release: (response: Response) => void = () => {}
    m.handle(() => new Promise<Response>(resolve => { release = resolve }))
    const first = pending.poll()
    m.setClock(3000)
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'rate' })
    pending.close(); release(Response.json({ ...m.ticket, status: 'ready' }))
    await expect(first).rejects.toMatchObject({ kind: 'cancelled' })
    m.handle(() => Response.json(m.ticket))
    const next = await m.client.start()
    m.handle(() => new Promise<Response>(resolve => { release = resolve }))
    const consumed = next.consume()
    next.close(); release(Response.json({ requestId: m.ticket.id, script: row(), cues: lines() }))
    await expect(consumed).rejects.toMatchObject({ kind: 'cancelled' })
  })
  it('cancels remotely once and clears local authority even when cancellation fails', async () => {
    const m = fixture(); const pending = await m.client.start()
    await pending.cancel()
    await expect(pending.poll()).rejects.toMatchObject({ kind: 'auth' })
    const uncertain = await m.client.start()
    m.handle(() => new Response(null, { status: 503 }))
    await expect(uncertain.cancel()).rejects.toMatchObject({ kind: 'network' })
    await expect(uncertain.cancel()).rejects.toMatchObject({ kind: 'auth' })
    const invalid = fixture(); const malformed = await invalid.client.start()
    invalid.handle(() => Response.json({ status: 'ready' }))
    await expect(malformed.cancel()).rejects.toMatchObject({ kind: 'protocol' })
  })
})
