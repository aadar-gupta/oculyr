import type { ConnectPage } from './connect.js'
import type { GlassesTextSummary } from './glasses.js'
import type { Folder } from './types.js'

export interface GlassesLibraryQuery {
  readonly folderId: string | null
  readonly foldersCursor: string | null
  readonly textsCursor: string | null
}

export interface GlassesFolder extends Folder {
  readonly parentId: string | null
}

export interface GlassesLibraryPage {
  readonly version: 1
  readonly ownerId: string
  readonly folderId: string | null
  readonly folder: GlassesFolder | null
  readonly parent: GlassesFolder | null
  readonly folders: ConnectPage<GlassesFolder>
  readonly texts: ConnectPage<GlassesTextSummary>
}
