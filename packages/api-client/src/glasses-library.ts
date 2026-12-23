import { parseRecord } from '@oculyr/shared-types'
import type { GlassesFolder, GlassesLibraryPage, GlassesLibraryQuery } from '@oculyr/shared-types'
import { page, scriptSummary } from './connect-shapes.js'
import { readFolder, uuid } from './mapping.js'

function exact(value: unknown, keys: readonly string[]) {
  const row = parseRecord(value, 'library')
  if (Object.keys(row).length !== keys.length || keys.some(key => !Object.hasOwn(row, key))) throw new Error('Invalid library shape')
  return row
}

export function libraryQuery(value: unknown): GlassesLibraryQuery {
  const row = exact(value, ['folderId', 'foldersCursor', 'textsCursor'])
  const nullableId = (value: unknown) => value === null ? null : uuid(value).toLowerCase()
  return Object.freeze({ folderId: nullableId(row.folderId), foldersCursor: nullableId(row.foldersCursor),
    textsCursor: nullableId(row.textsCursor) })
}

function folder(value: unknown, owner: string): GlassesFolder {
  const row = exact(value, ['id', 'owner_id', 'parent_id', 'name', 'created_at', 'updated_at'])
  const metadata = readFolder(row, owner)
  const parentId = row.parent_id === null ? null : uuid(row.parent_id)
  if (metadata.id === parentId || !metadata.name.trim() || Array.from(metadata.name).length > 200) throw new Error('Invalid folder relationship')
  return Object.freeze({ ...metadata, parentId })
}

export function libraryPage(value: unknown, owner: string, query: GlassesLibraryQuery): GlassesLibraryPage {
  const row = exact(value, ['version', 'ownerId', 'folderId', 'folder', 'parent', 'folders', 'texts'])
  if (row.version !== 1 || row.ownerId !== owner || row.folderId !== query.folderId) throw new Error('Unexpected library location')
  const current = row.folder === null ? null : folder(row.folder, owner)
  const parent = row.parent === null ? null : folder(row.parent, owner)
  if (query.folderId === null ? current !== null || parent !== null
    : current === null || current.id !== query.folderId
      || (current.parentId === null ? parent !== null : parent?.id !== current.parentId)
      || parent?.parentId === current.id) throw new Error('Invalid library context')
  const folders = page(exact(row.folders, ['items', 'nextCursor']), value => {
    const child = folder(value, owner)
    if (child.parentId !== query.folderId || child.id === current?.id || child.id === parent?.id) {
      throw new Error('Unexpected child folder')
    }
    return child
  }, query.foldersCursor)
  const texts = page(exact(row.texts, ['items', 'nextCursor']), value => {
    const text = exact(value, ['id', 'owner_id', 'folder_id', 'title', 'text_type', 'default_mode',
      'description', 'favourite', 'version', 'updated_at'])
    const folderId = text.folder_id === null ? null : uuid(text.folder_id)
    if (folderId !== query.folderId) throw new Error('Unexpected text folder')
    return Object.freeze({ ...scriptSummary(text, owner), folderId })
  }, query.textsCursor)
  return Object.freeze({ version: 1, ownerId: owner, folderId: query.folderId,
    folder: current, parent, folders, texts })
}
