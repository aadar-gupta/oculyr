import { useNavigate } from 'react-router-dom'
import type { LibrarySnapshot } from './library-store'
import { boundedNavigation } from './live-navigation'
import { LiveButton } from './live-theme'

export function LibraryParent({ library }: { library: LibrarySnapshot }) {
  const navigate = useNavigate()
  if (library.folderId === null) return null
  const parentId = library.currentFolder?.parentId ?? null
  const parentName = library.parentFolder?.name ?? 'Library'
  return <LiveButton title={parentId ? 'Parent folder' : 'Library root'}
    aria-label={parentId ? `Parent folder ${parentName}` : 'Library root'}
    aria-description={parentId ? `Open ${parentName}` : 'Open root folders and unfiled texts'}
    disabled={library.busy}
    onActivate={() => navigate(parentId ? `/folders/${parentId}` : '/', boundedNavigation(true))} />
}
