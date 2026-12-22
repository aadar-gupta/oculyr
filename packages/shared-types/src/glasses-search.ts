import { parseRecord, ValidationError } from './validation.js'
import type { TextType } from './types.js'

export const GLASSES_SEARCH_PAGE_SIZE = 5
export const GLASSES_SEARCH_QUERY_CHARACTERS = 200

export interface GlassesSearchQuery {
  readonly query: string
  readonly textType?: TextType | null
  readonly folderId?: string | null
  readonly unfoldered?: boolean
  readonly cursor?: string | null
}
export interface GlassesSearchRequest {
  readonly query: string
  readonly textType: TextType | null
  readonly folderId: string | null
  readonly unfoldered: boolean
  readonly cursor: string | null
}
export interface GlassesSearchItem {
  readonly id: string
  readonly title: string
  readonly textType: TextType
  readonly folderId: string | null
  readonly folderName: string | null
}
export interface GlassesSearchPage {
  readonly items: readonly GlassesSearchItem[]
  readonly nextCursor: string | null
}
function invalid(): never { throw new ValidationError('glasses.search', 'invalid search contract') }
function object(value: unknown, required: readonly string[], optional: readonly string[] = []) {
  const row = parseRecord(value, 'glasses.search')
  if (required.some(key => !Object.hasOwn(row, key)) ||
    Object.keys(row).some(key => !required.includes(key) && !optional.includes(key))) invalid()
  return row
}
function identity(value: unknown) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)) invalid()
  return value.toLowerCase()
}
function text(value: unknown) {
  if (typeof value !== 'string' || !value.trim() || Array.from(value).length > GLASSES_SEARCH_QUERY_CHARACTERS ||
    value.includes(String.fromCharCode(0)) || /[\uD800-\uDFFF]/u.test(value)) invalid()
  return value
}
/** Query text is literal: no wildcard expansion, trimming, normalization or coercion. */
export function parseGlassesSearchQuery(value: unknown): GlassesSearchRequest {
  const row = object(value, ['query'], ['textType', 'folderId', 'unfoldered', 'cursor'])
  if (Object.hasOwn(row, 'textType') && row.textType !== null && row.textType !== 'song' && row.textType !== 'speech') invalid()
  if (Object.hasOwn(row, 'unfoldered') && typeof row.unfoldered !== 'boolean') invalid()
  const folderId = Object.hasOwn(row, 'folderId') && row.folderId !== null ? identity(row.folderId) : null
  const cursor = Object.hasOwn(row, 'cursor') && row.cursor !== null ? identity(row.cursor) : null
  if (folderId !== null && row.unfoldered === true) invalid()
  const query = text(row.query)
  if (Array.from(query).some(character => {
    const point = character.codePointAt(0)!
    return point < 32 || point >= 127 && point <= 159
  })) invalid()
  return Object.freeze({ query, textType: row.textType === 'song' || row.textType === 'speech' ? row.textType : null,
    folderId, unfoldered: row.unfoldered === true, cursor })
}
/** Transport owner/query binding is checked, then omitted from the minimal caller result. */
export function parseGlassesSearchPage(value: unknown, ownerId: string, request: GlassesSearchRequest): GlassesSearchPage {
  const row = object(value, ['ownerId', 'query', 'items', 'nextCursor'])
  if (identity(row.ownerId) !== identity(ownerId)) invalid()
  const echo = object(row.query, ['query', 'textType', 'folderId', 'unfoldered', 'cursor'])
  const checked = parseGlassesSearchQuery(echo)
  if (Object.keys(checked).some(key => checked[key as keyof GlassesSearchRequest] !== request[key as keyof GlassesSearchRequest])) invalid()
  if (!Array.isArray(row.items) || row.items.length > GLASSES_SEARCH_PAGE_SIZE) invalid()
  const items = row.items.map((value): GlassesSearchItem => {
    const item = object(value, ['id', 'title', 'textType', 'folderId', 'folderName'])
    if (item.textType !== 'song' && item.textType !== 'speech') invalid()
    const folderId = item.folderId === null ? null : identity(item.folderId)
    const folderName = item.folderName === null ? null : text(item.folderName)
    if ((folderId === null) !== (folderName === null) ||
      request.textType !== null && item.textType !== request.textType ||
      request.folderId !== null && folderId !== request.folderId ||
      request.unfoldered && folderId !== null) invalid()
    return Object.freeze({ id: identity(item.id), title: text(item.title), textType: item.textType, folderId, folderName })
  })
  if (items.some((item, index) => item.id <= (index ? items[index - 1]!.id : request.cursor ?? ''))) invalid()
  const nextCursor = row.nextCursor === null ? null : identity(row.nextCursor)
  if (nextCursor !== null && (items.length !== GLASSES_SEARCH_PAGE_SIZE || nextCursor !== items.at(-1)!.id)) invalid()
  return Object.freeze({ items: Object.freeze(items), nextCursor })
}
