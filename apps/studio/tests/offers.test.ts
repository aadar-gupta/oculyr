import { afterEach, describe, expect, it, vi } from 'vitest'
import { ConnectError, OfferIssueError, OfferQr } from '@oculyr/api-client'
import type { OfferInfo, Script } from '@oculyr/shared-types'
import jsQR from 'jsqr'
import { document, id } from '../../../packages/api-client/tests/fixtures.js'
import { OfferStore } from '../src/offer-store.js'
import { sessionQr } from '../src/session-qr.js'

const readQr = jsQR as unknown as (pixels: Uint8ClampedArray, width: number, height: number) => { data: string } | null
afterEach(() => { vi.useRealTimers() })
function gate<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}
function fixture(script: Script = document()) {
  vi.useFakeTimers()
  let saved: Script | null = script
  const listeners = new Set<() => void>()
  const source = { savedScript: () => saved, subscribe: (listener: () => void) => {
    listeners.add(listener); return () => { listeners.delete(listener) }
  } }
  const info: OfferInfo = { id: id(60), scriptId: script.id, version: script.version,
    state: 'ready', expiresAt: new Date(Date.now() + 600_000).toISOString() }
  // Non-authorizing local fixture; it is never issued to any backend.
  const offer = new OfferQr(info, 'non-authorizing-fixture')
  const client = {
    issue: vi.fn(async () => offer), status: vi.fn(async () => info),
    cancel: vi.fn(async (): Promise<OfferInfo> => ({ ...info, state: 'cancelled' })), close: vi.fn(),
  }
  const unauthorized = vi.fn(); const factory = vi.fn(() => client)
  const store = new OfferStore(factory, source, unauthorized); store.start()
  return { store, client, factory, script, info, offer, unauthorized,
    change: (next: Script | null) => { saved = next; for (const listener of listeners) listener() } }
}
describe('Studio snapshot QR offers', () => {
  it.each(['x', '界', '🙂'])('accepts exactly 80 code points and blocks 81 without an issuance request (%s)', async glyph => {
    const base = document()
    const boundary = { ...base, cues: [{ ...base.cues[0]!, text: glyph.repeat(80) }] }
    const accepted = fixture(boundary)
    accepted.store.review(boundary.id)
    expect(await accepted.store.issue()).toBe(true)
    expect(accepted.client.issue).toHaveBeenCalledOnce()
    accepted.store.dispose()
    const overlong = { ...boundary, cues: [{ ...boundary.cues[0]!, text: glyph.repeat(81) }] }
    const blocked = fixture(overlong)
    blocked.store.review(overlong.id)
    expect(blocked.store.getSnapshot().review).toBeNull()
    expect(await blocked.store.issue()).toBe(false)
    expect(blocked.store.getSnapshot().error).toContain('80 characters')
    expect(blocked.client.issue).not.toHaveBeenCalled()
    expect(blocked.store.getSnapshot().receipts).toEqual([])
    expect(overlong.cues[0]!.text).toBe(glyph.repeat(81))
    blocked.store.dispose()
  })
  it('revalidates length at issue even if a nonconforming source mutates the reviewed object in place', async () => {
    const base = document()
    const mutable = { ...base, cues: [{ ...base.cues[0]!, text: 'x'.repeat(80) }] }
    const m = fixture(mutable)
    m.store.review(mutable.id)
    mutable.cues[0]!.text += 'x'
    expect(await m.store.issue()).toBe(false)
    expect(m.client.issue).not.toHaveBeenCalled()
    expect(m.store.getSnapshot().error).toContain('80 characters')
    m.store.dispose()
  })
  it('rechecks saved identity immediately before dispatch if a subscriber changes the draft', async () => {
    const m = fixture()
    m.store.review(m.script.id)
    const unsubscribe = m.store.subscribe(() => {
      if (m.store.getSnapshot().busy === 'issue') m.change(null)
    })
    expect(await m.store.issue()).toBe(false)
    expect(m.client.issue).not.toHaveBeenCalled()
    expect(m.store.getSnapshot().error).toContain('saved text changed')
    unsubscribe(); m.store.dispose()
  })
  it('rechecks cue length at dispatch if a nonconforming subscriber changes reviewed content', async () => {
    const base = document()
    const mutable = { ...base, cues: [{ ...base.cues[0]!, text: 'x'.repeat(80) }] }
    const m = fixture(mutable)
    m.store.review(mutable.id)
    const unsubscribe = m.store.subscribe(() => {
      if (m.store.getSnapshot().busy === 'issue') mutable.cues[0]!.text = 'x'.repeat(81)
    })
    expect(await m.store.issue()).toBe(false)
    expect(m.client.issue).not.toHaveBeenCalled()
    expect(m.store.getSnapshot().receipts).toEqual([])
    unsubscribe(); m.store.dispose()
  })
  it('keeps an unresolved old QR manageable after editing another saved version beyond the cap', async () => {
    const m = fixture()
    m.store.review(m.script.id); expect(await m.store.issue()).toBe(true)
    const original = m.store.getSnapshot().receipts[0]
    m.change({ ...m.script, version: m.script.version + 1, cues: [{ ...m.script.cues[0]!, text: 'x'.repeat(81) }] })
    m.store.review(m.script.id)
    expect(await m.store.issue()).toBe(false)
    expect(m.client.issue).toHaveBeenCalledOnce()
    expect(m.store.getSnapshot().receipts[0]).toEqual(original)
    expect(m.store.qrPayload(m.info.id)).not.toBeNull()
    expect(await m.store.manage(m.info.id, 'status')).toBe(true)
    expect(await m.store.manage(m.info.id, 'cancel')).toBe(true)
    expect(m.store.getSnapshot().receipts[0]?.state).toBe('cancelled')
    m.store.dispose()
  })
  it('allows an explicitly split, newly acknowledged version without rewriting the old long line', async () => {
    const base = document()
    const old = { ...base, cues: [{ ...base.cues[0]!, text: 'x'.repeat(81), beatOverride: 0.5, durationOverrideMs: 1234.5 }] }
    const m = fixture(old)
    m.store.review(old.id); expect(await m.store.issue()).toBe(false)
    const repaired = { ...old, version: old.version + 1, cues: [
      { ...old.cues[0]!, text: 'x'.repeat(40) },
      { ...old.cues[0]!, id: id(999), position: 1, text: 'x'.repeat(41) },
    ] }
    m.change(repaired); m.store.review(repaired.id)
    m.client.issue.mockResolvedValueOnce(new OfferQr({ ...m.info, version: repaired.version }, 'non-authorizing-fixture'))
    expect(await m.store.issue()).toBe(true)
    expect(m.client.issue).toHaveBeenCalledWith(repaired.id, repaired.version, expect.any(AbortSignal))
    expect(old.cues[0]!.text).toBe('x'.repeat(81))
    expect(repaired.cues[0]!).toMatchObject({ id: old.cues[0]!.id, beatOverride: 0.5, durationOverrideMs: 1234.5 })
    m.store.dispose()
  })
  it('requires saved review, never implicitly saves, and serializes duplicate generation', async () => {
    const m = fixture(); m.change(null); m.store.review(m.script.id)
    expect(await m.store.issue()).toBe(false); expect(m.client.issue).not.toHaveBeenCalled()
    m.change(m.script); m.store.review(m.script.id)
    expect(m.client.issue).not.toHaveBeenCalled()
    const pending = gate<OfferQr>(); m.client.issue.mockReturnValueOnce(pending.promise)
    const issuing = m.store.issue()
    expect(await m.store.issue()).toBe(false); expect(await m.store.manage(m.info.id, 'cancel')).toBe(false)
    pending.resolve(m.offer); expect(await issuing).toBe(true)
    expect(m.client.issue).toHaveBeenCalledOnce()
    expect(m.client.issue).toHaveBeenCalledWith(m.script.id, m.script.version, expect.any(AbortSignal))
    expect(m.store.getSnapshot().receipts[0]?.state).toBe('ready')
    expect(JSON.stringify(m.store.getSnapshot()).includes('non-authorizing-fixture')).toBe(false)
    m.store.dispose()
  })
  it('invalidates dirty or changed saved reviews', async () => {
    const m = fixture(); m.store.review(m.script.id); m.change(null)
    expect(m.store.getSnapshot().review).toBeNull()
    expect(await m.store.issue()).toBe(false)
    m.change(m.script); m.store.review(m.script.id); m.change({ ...m.script, version: 2 })
    expect(m.store.getSnapshot().review).toBeNull(); expect(m.client.issue).not.toHaveBeenCalled()
    m.store.dispose()
  })
  it('retains uncertain safe identities without replay or recovering a lost capability', async () => {
    const m = fixture(); m.store.review(m.script.id)
    m.client.issue.mockRejectedValueOnce(new OfferIssueError(new ConnectError('network'), m.info.id))
    expect(await m.store.issue()).toBe(false); expect(await m.store.issue()).toBe(false)
    expect(m.client.issue).toHaveBeenCalledOnce()
    expect(m.store.getSnapshot().receipts[0]).toMatchObject({ id: m.info.id, scriptId: m.script.id, state: 'unknown', expiresAt: null })
    expect(m.store.qrPayload(m.info.id)).toBeNull()
    expect(await m.store.manage(m.info.id, 'status')).toBe(true)
    expect(m.store.getSnapshot().receipts[0]?.state).toBe('ready')
    expect(m.store.qrPayload(m.info.id)).toBeNull()
    expect(await m.store.manage(m.info.id, 'cancel')).toBe(true)
    expect(m.store.getSnapshot().receipts[0]?.state).toBe('cancelled'); m.store.dispose()
  })
  it('truthfully reconciles claimed cancellation and clears local QR references', async () => {
    const m = fixture(); m.store.review(m.script.id); await m.store.issue()
    expect(m.store.qrPayload(m.info.id) !== null).toBe(true)
    m.client.cancel.mockResolvedValueOnce({ ...m.info, state: 'claimed' })
    await m.store.manage(m.info.id, 'cancel')
    expect(m.store.getSnapshot().receipts[0]?.state).toBe('claimed')
    expect(m.store.qrPayload(m.info.id)).toBeNull()
    expect(await m.store.manage(m.info.id, 'cancel')).toBe(false); m.store.dispose()
  })
  it('forgets route-owned QRs without server cancellation and ignores late route-owned secrets', async () => {
    const m = fixture(); m.store.review(m.script.id)
    const delayed = gate<OfferQr>(); m.client.issue.mockReturnValueOnce(delayed.promise)
    const result = m.store.issue(); m.store.forgetQrs(); delayed.resolve(m.offer); await result
    expect(m.store.qrPayload(m.info.id)).toBeNull()
    expect(m.offer.qrPayload).toBeNull()
    expect(m.store.getSnapshot().receipts[0]?.state).toBe('ready')
    expect(m.client.cancel).not.toHaveBeenCalled(); m.store.dispose()
  })
  it('expires private copies and suspends actions during shared rate cooldowns', async () => {
    const m = fixture(); m.store.review(m.script.id); await m.store.issue()
    m.client.status.mockRejectedValueOnce(new ConnectError('rate', 7000))
    expect(await m.store.manage(m.info.id, 'status')).toBe(false)
    expect(await m.store.manage(m.info.id, 'cancel')).toBe(false)
    vi.advanceTimersByTime(7000); expect(await m.store.manage(m.info.id, 'status')).toBe(true)
    vi.advanceTimersByTime(600_000); m.store.expire()
    expect(m.store.qrPayload(m.info.id)).toBeNull()
    expect(m.store.getSnapshot().receipts[0]?.state).toBe('expired'); m.store.dispose()
  })
  it('does not revive old responses or old auth failures after Strict Mode restart', async () => {
    const m = fixture(); m.store.review(m.script.id)
    const delayed = gate<OfferQr>(); m.client.issue.mockReturnValueOnce(delayed.promise)
    const pending = m.store.issue(); m.store.dispose(); m.store.start()
    delayed.resolve(m.offer); expect(await pending).toBe(false)
    expect(m.store.getSnapshot().receipts).toEqual([]); expect(m.offer.qrPayload).toBeNull()
    expect(m.factory).toHaveBeenCalledTimes(2)
    m.store.review(m.script.id)
    const old = gate<OfferQr>(); m.client.issue.mockImplementationOnce(async () => { await old.promise; throw new ConnectError('auth') })
    const failure = m.store.issue(); m.store.dispose(); m.store.start(); old.resolve(m.offer)
    expect(await failure).toBe(false); expect(m.unauthorized).not.toHaveBeenCalled(); m.store.dispose()
  })
  it('uses fixed errors and does not label failed status/cancel as success', async () => {
    const m = fixture(); m.store.review(m.script.id); await m.store.issue()
    for (const kind of ['auth', 'invalid', 'forbidden', 'unavailable', 'expired', 'conflict', 'network', 'protocol', 'cancelled'] as const) {
      m.client.status.mockRejectedValueOnce(new ConnectError(kind))
      expect(await m.store.manage(m.info.id, 'status')).toBe(false)
      expect(m.store.getSnapshot().receipts[0]?.state).toBe('ready')
      expect(m.store.getSnapshot().error).toBeTruthy()
    }
    expect(m.unauthorized).toHaveBeenCalledOnce(); m.store.dispose()
  })
  it('refuses metadata that would rebind a receipt to another text or saved version', async () => {
    const m = fixture(); m.store.review(m.script.id); await m.store.issue()
    for (const patch of [{ scriptId: id(99) }, { version: m.script.version + 1 }, { expiresAt: new Date(Date.now() + 1000).toISOString() }]) {
      m.client.status.mockResolvedValueOnce({ ...m.info, ...patch })
      expect(await m.store.manage(m.info.id, 'status')).toBe(false)
      expect(m.store.getSnapshot().receipts[0]).toMatchObject({ scriptId: m.script.id, version: m.script.version, state: 'ready' })
    }
    m.store.dispose()
  })
  it('independently decodes local QR matrices without an image file or authorizing fixture', () => {
    const payload = 'oculyr-text:1:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa:NON_AUTHORIZING_VISUAL_FIXTURE'
    const modules = sessionQr(payload); const scale = 6; const width = (modules.size + 8) * scale
    const pixels = new Uint8ClampedArray(width * width * 4).fill(255)
    for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) {
      if (!modules.get(y, x)) continue
      for (let dy = 0; dy < scale; dy++) for (let dx = 0; dx < scale; dx++) {
        const offset = (((y + 4) * scale + dy) * width + (x + 4) * scale + dx) * 4
        pixels[offset] = pixels[offset + 1] = pixels[offset + 2] = 0
      }
    }
    expect(readQr(pixels, width, width)?.data === payload).toBe(true)
  })
})
