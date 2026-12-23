import type { Profile, Script, UserPreferences } from '@oculyr/shared-types'
import type { Workspace } from './model.js'

export type SaveStatus = 'dirty' | 'saving' | 'saved' | 'error' | 'loading'
export type FolderSaveStatus = SaveStatus | 'conflict' | 'attention'
export interface StudioSnapshot {
  readonly workspace: Workspace
  readonly status: SaveStatus
  readonly error: string | null
  readonly blocked: boolean
  readonly profile?: Profile | undefined
  readonly preferences?: UserPreferences | undefined
}
export interface StudioStorePort {
  readonly owner: string
  readonly kind: 'cloud'
  getSnapshot(): StudioSnapshot
  subscribe(listener: () => void): () => void
  hasUnsavedChanges(id?: string): boolean
  textStatus(id: string): SaveStatus
  folderStatus(id: string): FolderSaveStatus
  savedScript?(id: string): Script | null
  mutate(change: (workspace: Workspace) => Workspace): boolean
  saveText(id: string): Promise<void>
  saveFolder(id: string): Promise<void>
  moveFolder(id: string, parentId: string | null): Promise<void>
  removeText(id: string): Promise<void>
  removeFolder(id: string): Promise<void>
  reload(): void
  dispose(): void
  updateProfile?(name: string): Promise<void>
  updatePreferences?(value: UserPreferences): Promise<void>
}
