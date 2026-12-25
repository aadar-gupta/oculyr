import type { Folder } from '@oculyr/shared-types'
import { editText } from './model.js'
import { moveDestination } from './move-destination.js'
import type { StudioStorePort } from './store-types.js'

export function folderMoveAllowed(folders: readonly Folder[], owner: string, id: string, destination: string | null) {
  const source = folders.find(folder => folder.id === id && folder.ownerId === owner)
  return Boolean(source && (source.parentId ?? null) !== destination
    && moveDestination(folders, owner, id).available
    && moveDestination(folders, owner, destination, id).available)
}

export async function moveFolderConfirmed(store: StudioStorePort, id: string, destination: string | null): Promise<string | null> {
  const before = store.getSnapshot()
  if (before.blocked || before.status === 'saving') return 'Wait for the current operation before moving this folder.'
  if (!folderMoveAllowed(before.workspace.folders, store.owner, id, destination)) {
    return 'Choose an available folder outside this folder and its contents.'
  }
  await store.moveFolder(id, destination)
  const after = store.getSnapshot()
  const folder = after.workspace.folders.find(folder => folder.id === id && folder.ownerId === store.owner)
  return !after.blocked && folder && (folder.parentId ?? null) === destination ? null
    : after.error ?? 'The move could not be confirmed. Check the folder location before trying again.'
}

/** One explicit move saves only the selected text's captured draft, never the workspace. */
export async function moveTextAndSave(store: StudioStorePort, id: string, destination: string | null): Promise<string | null> {
  const before = store.getSnapshot()
  if (before.blocked || before.status === 'saving') return 'Wait for the current operation before moving this text.'
  const script = before.workspace.scripts.find(script => script.id === id && script.ownerId === store.owner)
  if (!script) return 'This text is no longer available.'
  if (!moveDestination(before.workspace.folders, store.owner, destination).available) {
    return 'This folder is no longer available. Choose another destination.'
  }
  if (script.folderId !== destination && !store.mutate(state => editText(state, id, () => ({ folderId: destination })))) {
    return 'This text could not be moved. Your previous folder is unchanged.'
  }
  await store.saveText(id)
  const saved = store.savedScript?.(id)
  return saved && saved.ownerId === store.owner && saved.folderId === destination ? null
    : store.getSnapshot().error ?? 'The move and save could not be confirmed. Your pending text remains in memory; retry Save text or export before leaving.'
}
