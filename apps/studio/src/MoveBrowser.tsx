import { useEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { ChevronRight, Folder } from 'lucide-react'
import { Dialog } from './components'
import { useStudio } from './context'
import { moveDestination } from './move-destination'

export function MoveBrowser({ kind, name, currentFolderId, movingFolderId, onClose, returnFocus, move }: {
  kind: 'text' | 'folder'; name: string; currentFolderId: string | null; movingFolderId?: string
  onClose(): void; returnFocus: RefObject<HTMLElement | null>
  move(folderId: string | null): string | null | Promise<string | null>
}) {
  const { workspace, store, status } = useStudio()
  const [location, setLocation] = useState(currentFolderId)
  const [issue, setIssue] = useState('')
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const mounted = useRef(true)
  const heading = useRef<HTMLHeadingElement>(null)
  const destination = moveDestination(workspace.folders, store.owner, location, movingFolderId)
  const current = moveDestination(workspace.folders, store.owner, currentFolderId)
  const busy = saving || status === 'saving'
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  useEffect(() => { heading.current?.focus() }, [location])
  function browse(id: string | null) {
    if (busy) return
    setLocation(id); setIssue('')
  }
  async function confirm() {
    if (pending.current || busy || !destination.available || location === currentFolderId) return
    pending.current = true; setSaving(true); setIssue('')
    try {
      const problem = await move(location)
      if (!mounted.current) return
      if (problem) setIssue(problem)
      else onClose()
    } catch {
      if (mounted.current) setIssue('The move could not be confirmed. Check the location before trying again.')
    } finally {
      pending.current = false
      if (mounted.current) setSaving(false)
    }
  }
  return <Dialog title={`Move ${kind}`} onClose={onClose} returnFocus={returnFocus}>
    <div className="move-browser">
      <div className="move-summary">
        <p>Move <strong>{name}</strong></p>
        <p className="muted">Current location: {current.available ? current.path : 'Unavailable'}</p>
      </div>
      <nav className="move-breadcrumb" aria-label="Destination breadcrumb">
        <ol>
          <li>{location === null ? <span aria-current="page">Text library</span>
            : <button type="button" className="text-action" disabled={busy} onClick={() => browse(null)}>Text library</button>}</li>
          {destination.trail.map((folder, index) => <li key={folder.id}>
            <ChevronRight size={14} aria-hidden="true" />
            {index === destination.trail.length - 1 ? <span aria-current="page">{folder.name}</span>
              : <button type="button" className="text-action" disabled={busy} onClick={() => browse(folder.id)}>{folder.name}</button>}
          </li>)}
        </ol>
      </nav>
      <div className="move-folder-pane">
        <h3 ref={heading} tabIndex={-1}>{destination.available ? destination.trail.at(-1)?.name ?? 'Text library' : 'Destination unavailable'}</h3>
        <div className="move-folder-list" role="region" aria-label="Destination folders">
          {!destination.available ? <p className="muted">This folder is no longer available. Choose Text library to browse again.</p>
            : destination.children.length ? <ul>{destination.children.map(folder => <li key={folder.id}>
              <button type="button" className="move-folder-row" aria-label={`Open folder ${folder.name}`}
                disabled={busy || folder.id === movingFolderId} onClick={() => browse(folder.id)}
                aria-description={folder.id === movingFolderId ? 'This folder cannot be moved into itself.' : undefined}>
                <Folder size={20} aria-hidden="true" /><span>{folder.name}</span>
                {folder.id === movingFolderId ? <small aria-hidden="true">Moving this folder</small> : <ChevronRight size={18} aria-hidden="true" />}
              </button>
            </li>)}</ul> : <p className="muted">No subfolders in this location.</p>}
        </div>
      </div>
      {workspace.folders.length === 0 && kind === 'text' && <p className="muted">Create a folder from the library to organize this text.</p>}
      <p className="move-destination" role="status" aria-label="Chosen destination">
        Destination: <strong>{destination.path}</strong>
      </p>
      {location === currentFolderId && destination.available && <p className="muted">This {kind} is already in this location. Open a folder or use the breadcrumb to choose another.</p>}
      <p className="muted">{kind === 'text' ? 'Moving saves this text, including its pending edits. Other drafts stay unsaved.'
        : 'This moves the folder and its contents. Unsaved writing is not saved.'}</p>
      {issue && <p className="error-copy" role="alert">{issue}</p>}
      <div className="form-actions">
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="primary" disabled={busy || !destination.available || location === currentFolderId}
          onClick={() => void confirm()}>{saving ? 'Moving…' : 'Move here'}</button>
      </div>
    </div>
  </Dialog>
}
