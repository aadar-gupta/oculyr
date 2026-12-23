import type { Folder } from '@oculyr/shared-types'
import { folderTrail } from './model.js'

export function moveDestination(folders: readonly Folder[], ownerId: string, folderId: string | null, movingId?: string) {
  const owned = folders.filter(folder => folder.ownerId === ownerId)
  try {
    const trail = folderTrail(owned, folderId)
    if (movingId && trail.some(folder => folder.id === movingId)) throw new Error('Invalid destination')
    return Object.freeze({
      available: true,
      trail: Object.freeze(trail),
      children: Object.freeze(owned.filter(folder => (folder.parentId ?? null) === folderId)
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))),
      path: ['Text library', ...trail.map(folder => folder.name)].join(' / '),
    })
  } catch {
    return Object.freeze({ available: false, trail: Object.freeze([] as Folder[]),
      children: Object.freeze([] as Folder[]), path: 'Destination unavailable' })
  }
}
