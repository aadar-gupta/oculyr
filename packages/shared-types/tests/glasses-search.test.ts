import { describe, expect, it } from 'vitest'
import { parseGlassesSearchPage, parseGlassesSearchQuery } from '../src/glasses-search.js'

const id = (n: number) => `aaaaaaaa-aaaa-4aaa-8aaa-${String(n).padStart(12, '0')}`
const owner = id(1)
const request = parseGlassesSearchQuery({ query: 'Light' })
const item = { id: id(10), title: 'First Light', textType: 'song', folderId: null, folderName: null }
const reply = () => ({ ownerId: owner, query: request, items: [item], nextCursor: null })

describe('bounded glasses title-search contracts', () => {
  it('preserves literal spaces, Unicode and wildcard-shaped query text', () => {
    for (const query of [' Light ', '%_\\', '😀'.repeat(200), '界', 'e\u0301', '<script>']) {
      expect(parseGlassesSearchQuery({ query }).query).toBe(query)
    }
    expect(request).toEqual({ query: 'Light', textType: null, folderId: null, unfoldered: false, cursor: null })
    expect(Object.isFrozen(request)).toBe(true)
    expect(parseGlassesSearchQuery({ query: 'A', folderId: id(2).toUpperCase(), cursor: id(3).toUpperCase(), textType: 'speech' }))
      .toMatchObject({ folderId: id(2), cursor: id(3), textType: 'speech' })
    expect(parseGlassesSearchQuery({ query: 'A', unfoldered: true }).unfoldered).toBe(true)
  })
  it.each([null, [], {}, { query: '' }, { query: '\u00a0' }, { query: '😀'.repeat(201) },
    { query: 'A\nB' }, { query: 'A\u0085B' }, { query: '\ud800' }, { query: 1 },
    { query: 'A', textType: 'timed' }, { query: 'A', textType: undefined },
    { query: 'A', unfoldered: 1 }, { query: 'A', folderId: 'bad' }, { query: 'A', cursor: '' },
    { query: 'A', folderId: id(2), unfoldered: true }, { query: 'A', ownerId: owner },
    { query: 'A', limit: 100 }, { query: 'A', folderId: undefined }])('rejects invalid request %j', value => {
    expect(() => parseGlassesSearchQuery(value)).toThrow()
  })
  it('returns only immutable candidate metadata and preserves stored Unicode labels', () => {
    const result = parseGlassesSearchPage(reply(), owner, request)
    expect(result).toEqual({ items: [item], nextCursor: null })
    expect(Object.isFrozen(result) && Object.isFrozen(result.items) && Object.isFrozen(result.items[0])).toBe(true)
    const value = { ...reply(), items: [{ ...item, title: '😀'.repeat(200), folderId: id(2), folderName: 'A\nB' }] }
    expect(parseGlassesSearchPage(value, owner, request).items[0]?.title).toBe('😀'.repeat(200))
  })
  it.each([
    { ownerId: id(2) }, { query: { ...request, query: 'Other' } },
    { query: { ...request, cursor: id(9) } }, { query: { ...request, ownerId: owner } },
    { items: Array(6).fill(item) }, { items: [item, item] },
    { items: [{ ...item, id: 'bad' }] }, { items: [{ ...item, textType: 'unknown' }] },
    { items: [{ ...item, title: '' }] }, { items: [{ ...item, title: '\ud800' }] },
    { items: [{ ...item, folderId: id(2) }] }, { items: [{ ...item, folderName: 'Foreign' }] },
    { items: [{ ...item, snapshot: {} }] }, { nextCursor: id(11) },
    { nextCursor: item.id }, { extra: true }, { items: 'bad' },
  ])('rejects malformed or mismatched response %j', patch => {
    expect(() => parseGlassesSearchPage({ ...reply(), ...patch }, owner, request)).toThrow()
  })
  it('enforces filters, increasing keysets and exact five-item continuation', () => {
    for (const filter of [{ textType: 'speech' as const }, { folderId: id(2) }, { cursor: item.id }]) {
      const query = parseGlassesSearchQuery({ query: 'Light', ...filter })
      expect(() => parseGlassesSearchPage({ ...reply(), query }, owner, query)).toThrow()
    }
    const query = parseGlassesSearchQuery({ query: 'Light', unfoldered: true })
    expect(() => parseGlassesSearchPage({ ...reply(), query, items: [{ ...item, folderId: id(2), folderName: 'Folder' }] }, owner, query)).toThrow()
    const items = Array.from({ length: 5 }, (_, i) => ({ ...item, id: id(i + 10) }))
    expect(parseGlassesSearchPage({ ...reply(), items, nextCursor: id(14) }, owner, request).nextCursor).toBe(id(14))
    expect(() => parseGlassesSearchPage({ ...reply(), items: [...items].reverse() }, owner, request)).toThrow()
    expect(parseGlassesSearchPage({ ...reply(), items: [] }, owner, request).items).toEqual([])
  })
})
