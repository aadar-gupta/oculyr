import { useEffect, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ChevronRight, Folder, FolderInput, Search, Star, Trash2 } from 'lucide-react'
import type { Folder as StudioFolder } from '@oculyr/shared-types'
import { useStudio } from './context'
import { editText, folderLabel, folderTrail, libraryPath, newId, nowIso, TEXT_TYPE_LABELS } from './model'
import type { StudioScript } from './model'
import { Dialog, EmptyState, NameDialog, TextTypeIcon } from './components'
import { MoveTextDialog } from './Editor'
import { downloadBackup } from './backup'
import { AccountSettings } from './AccountSettings'
import { ConnectedGlasses } from './GlassesControls'
import { CardTitle } from './CardTitle'

export function TextCard({ script, actions }: { script: StudioScript; actions: ReactNode }) {
  const { store, status } = useStudio()
  const excerpt = script.cues.find(cue => cue.text.trim())?.text || 'An empty canvas for your next performance.'
  return (
    <article className="text-card">
      <div className="card-top"><span className="file-icon"><TextTypeIcon type={script.textType} size={22} /></span>
        <div className="card-controls">
        <button className={`icon-button favourite ${script.favourite ? 'is-favourite' : ''}`}
          aria-label={`${script.favourite ? 'Remove favourite' : 'Mark favourite'} ${script.title}`}
          disabled={status === 'saving'}
          aria-pressed={script.favourite} onClick={() => store.mutate(state => ({
            ...state, scripts: state.scripts.map(item => item.id === script.id ? { ...item, favourite: !item.favourite, updatedAt: nowIso(), version: item.version + 1 } : item),
          }))}><Star size={18} fill={script.favourite ? 'currentColor' : 'none'} /></button>
          {actions}
        </div>
      </div>
      <h3 aria-label={script.title}><CardTitle value={script.title} label={`Text title ${script.title}`} disabled={status === 'saving'}
        apply={title => store.mutate(state => editText(state, script.id, () => ({ title })))
          ? null : 'This title could not be changed. Your previous draft is retained.'} /></h3>
      <Link to={`/scripts/${script.id}`} className="text-card-link" aria-label={`${script.title} ${excerpt}`}>
        <p>{excerpt}</p></Link>
      <div className="card-bottom"><span>{TEXT_TYPE_LABELS[script.textType]} · {script.cues.length} cues</span>
        <span className="mode-pill">{script.defaultMode === 'bpm' ? `${script.presets.bpm.bpm} BPM` : script.defaultMode === 'time' ? `${script.presets.time.durationMs / 1000}s / cue` : 'Manual'}</span></div>
      {store.hasUnsavedChanges(script.id) && <div className="form-actions">
        <span className="muted">Unsaved text</span>
        <button className="secondary" aria-label={`Save text ${script.title}`} disabled={status === 'saving'}
          onClick={() => void store.saveText(script.id)}>Save text</button>
      </div>}
    </article>
  )
}

export function LibraryPage() {
  const { folderId } = useParams()
  return <FolderLibrary key={folderId ?? 'root'} folderId={folderId ?? null} />
}

function FolderLibrary({ folderId }: { folderId: string | null }) {
  const { workspace, store, status } = useStudio()
  const [search, setSearch] = useState('')
  const [textType, setTextType] = useState('all')
  const [favourites, setFavourites] = useState(false)
  const [creatingFolder, setCreatingFolder] = useState(false)
  const [moving, setMoving] = useState<{ kind: 'text' | 'folder'; id: string } | null>(null)
  const moveFocus = useRef<HTMLElement>(null)
  const movingText = moving?.kind === 'text' ? workspace.scripts.find(script => script.id === moving.id) : null
  const movingFolder = moving?.kind === 'folder' ? workspace.folders.find(folder => folder.id === moving.id) : null
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])
  useEffect(() => {
    if (!moving && moveFocus.current && !moveFocus.current.isConnected) heading.current?.focus()
  }, [moving])
  const currentFolder = workspace.folders.find(folder => folder.id === folderId)
  if (folderId !== null && !currentFolder) return <EmptyState title="Folder not found">
    This folder is no longer available. <Link to="/library">Return to your library</Link>
  </EmptyState>
  const trail = folderTrail(workspace.folders, folderId)
  const query = search.toLocaleLowerCase()
  const folders = workspace.folders.filter(folder => (folder.parentId ?? null) === folderId
    && folder.name.toLocaleLowerCase().includes(query)).sort((a, b) => a.name.localeCompare(b.name))
  const scripts = workspace.scripts.filter(script =>
    (textType === 'all' || script.textType === textType) &&
    (!favourites || script.favourite) && script.folderId === folderId
    && `${script.title} ${script.description} ${script.cues.map(cue => cue.text).join(' ')}`.toLocaleLowerCase().includes(query),
  ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  function renamedFolder(item: StudioFolder, name: string): string | null {
    if (workspace.folders.some(folder => folder.id !== item.id && (folder.parentId ?? null) === (item.parentId ?? null)
      && folder.name.trim().toLocaleLowerCase() === name.toLocaleLowerCase())) return 'A folder with that name already exists here.'
    const changed = store.mutate(state => ({ ...state,
      folders: state.folders.map(folder => folder.id === item.id ? { ...folder, name, updatedAt: nowIso() } : folder) }))
    if (!changed) return 'This folder name could not be changed. The previous name is retained.'
    void store.saveFolder(item.id)
    return null
  }
  function remove(kind: 'folder' | 'text', id: string, name: string) {
    const prompt = kind === 'folder' ? `Delete folder "${name}"? Its texts will have no folder. No texts will be deleted.`
      : `Delete "${name}" and its cues?`
    if (!window.confirm(prompt)) return
    void (kind === 'folder' ? store.removeFolder(id) : store.removeText(id)).then(() => {
      const current = store.getSnapshot().workspace
      if (!(kind === 'folder' ? current.folders : current.scripts).some(item => item.id === id)) heading.current?.focus()
    })
  }
  return (
    <>
      <nav className="library-breadcrumb" aria-label="Folder breadcrumb">
        <ol><li>{folderId === null ? <span aria-current="page">Text library</span> : <Link to="/library">Text library</Link>}</li>
          {trail.map((folder, index) => <li key={folder.id}><ChevronRight size={14} aria-hidden="true" />
            {index === trail.length - 1 ? <span aria-current="page">{folder.name}</span>
              : <Link to={libraryPath(folder.id)}>{folder.name}</Link>}</li>)}</ol>
      </nav>
      <div className="page-heading"><div><span className="eyebrow">ALL YOUR WORDS, ONE PLACE</span><h1 ref={heading} tabIndex={-1}>{currentFolder?.name ?? 'Text library'}</h1><p className="muted">{currentFolder ? 'Texts and folders in this folder.' : 'Write it once. Make it yours.'}</p></div>
        <button className="secondary" disabled={status === 'saving'} onClick={() => setCreatingFolder(true)}><Folder size={18} />New folder</button></div>
      <div className="library-toolbar">
        <label className="search-field"><Search size={18} /><input aria-label="Search this folder" placeholder="Search this folder…" value={search} onChange={event => setSearch(event.target.value)} /></label>
        <label className="compact-select">Text type<select aria-label="Filter by text type" value={textType} onChange={event => setTextType(event.target.value)}>
          <option value="all">All types</option><option value="song">Song</option><option value="speech">Speech</option>
        </select></label>
        <button className={`secondary ${favourites ? 'selected' : ''}`} aria-pressed={favourites} onClick={() => setFavourites(!favourites)}><Star size={16} />Favourites</button>
      </div>
      <p className="library-search-scope muted">Search applies to this location. Text type and Favourites filter texts; folders remain available to open.</p>
      <h2 className="sr-only">Library contents</h2>
      <div className="section-heading"><span className="muted" aria-live="polite">{folders.length} {folders.length === 1 ? 'folder' : 'folders'} · {scripts.length} {scripts.length === 1 ? 'text' : 'texts'}</span></div>
      {folders.length || scripts.length ? <div className="text-grid">{folders.map(item => {
        const children = workspace.folders.filter(folder => folder.parentId === item.id).length
        const texts = workspace.scripts.filter(script => script.folderId === item.id).length
        const saveState = store.folderStatus(item.id)
        return <div key={item.id}>
          <article className="folder-card">
            <div className="card-top">
              <Link to={libraryPath(item.id)} className="folder-card-link" aria-label={`Open folder ${item.name}`}
                aria-describedby={`folder-count-${item.id}`} title={`Open folder ${item.name}`}>
                <span className="file-icon"><Folder size={22} aria-hidden="true" /></span><ChevronRight size={18} aria-hidden="true" />
              </Link>
              <div className="card-controls">
                <button className="icon-button" aria-label={`Move folder ${item.name}`} title="Move folder" disabled={status === 'saving'}
                  onClick={event => { moveFocus.current = event.currentTarget; setMoving({ kind: 'folder', id: item.id }) }}>
                  <FolderInput size={18} aria-hidden="true" /></button>
                <button className="icon-button danger" aria-label={`Delete folder ${item.name}`} disabled={status === 'saving' || children > 0}
                  title={children > 0 ? 'Remove subfolders before deleting this folder.' : 'Delete folder'}
                  onClick={() => remove('folder', item.id, item.name)}><Trash2 size={18} aria-hidden="true" /></button>
              </div>
            </div>
            <h3 aria-label={item.name}><CardTitle value={item.name} label={`Folder title ${item.name}`} disabled={status === 'saving'}
              apply={name => renamedFolder(item, name)} /></h3>
            <p id={`folder-count-${item.id}`} className="muted">{children} {children === 1 ? 'folder' : 'folders'} · {texts} {texts === 1 ? 'text' : 'texts'}</p>
            <div className="card-bottom"><span>Folder</span><span className={['error', 'conflict', 'attention'].includes(saveState) ? 'error-copy' : undefined}
              role="status" aria-label={`Folder sync ${item.name}`}>
              {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved'
                : saveState === 'conflict' ? 'Save conflict' : saveState === 'error' ? 'Not saved'
                  : saveState === 'attention' ? 'Check folder operation' : 'Unsaved folder'}
            </span></div>
            {saveState === 'error' && <button className="text-action" onClick={() => {
              void store.saveFolder(item.id).then(() => { if (store.folderStatus(item.id) === 'saved') heading.current?.focus() })
            }}
              aria-label={`Retry folder sync ${item.name}`}>Retry sync</button>}
            {(saveState === 'dirty' || saveState === 'error' || saveState === 'conflict') && <p className="folder-sync-warning muted">
              Keep this tab open until saved. Resolve any account warning before reloading.
            </p>}
            {saveState === 'attention' && <p className="folder-sync-warning muted">Review the account warning before repeating this operation.</p>}
            {children > 0 && <p className="folder-delete-hint muted">Remove subfolders before deleting this folder.</p>}
          </article>
        </div>
      })}{scripts.map(script => <div key={script.id}>
        <TextCard script={script} actions={<>
          <button className="icon-button" title="Move text" aria-label={`Move text ${script.title}`} disabled={status === 'saving'} onClick={event => {
            moveFocus.current = event.currentTarget; setMoving({ kind: 'text', id: script.id })
          }}><FolderInput size={18} aria-hidden="true" /></button>
          <button className="icon-button danger" title="Delete text" aria-label={`Delete ${script.title}`} disabled={status === 'saving'}
            onClick={() => remove('text', script.id, script.title)}><Trash2 size={18} aria-hidden="true" /></button>
        </>} /></div>)}</div> : <EmptyState title={search || textType !== 'all' || favourites ? 'No matching items' : 'This folder is empty'}>
          {search || textType !== 'all' || favourites ? 'Try another search or change the text filters.' : 'Create a text or a folder here to get started.'}
        </EmptyState>}
      {creatingFolder && <NameDialog title="New folder" onClose={() => setCreatingFolder(false)}
        onSubmit={name => {
          const id = newId()
          const changed = store.mutate(state => ({ ...state,
            folders: [...state.folders, { id, name, parentId: folderId, ownerId: store.owner, createdAt: nowIso(), updatedAt: nowIso() }] }))
          if (changed) void store.saveFolder(id)
          return changed
        }} />}
      {movingText && <MoveTextDialog script={movingText} onClose={() => setMoving(null)} returnFocus={moveFocus} />}
      {movingFolder && <MoveFolderDialog folder={movingFolder} onClose={() => setMoving(null)} returnFocus={moveFocus} />}
    </>
  )
}

function MoveFolderDialog({ folder, onClose, returnFocus }: {
  folder: StudioFolder; onClose(): void; returnFocus: RefObject<HTMLElement | null>
}) {
  const { workspace, store, status } = useStudio()
  const [destination, setDestination] = useState(folder.parentId ?? '')
  const [issue, setIssue] = useState('')
  const select = useRef<HTMLSelectElement>(null)
  useEffect(() => { select.current?.focus() }, [])
  const destinations = workspace.folders.filter(item => !folderTrail(workspace.folders, item.id).some(ancestor => ancestor.id === folder.id))
  return <Dialog title="Move folder" onClose={onClose} returnFocus={returnFocus}>
    <form onSubmit={event => {
      event.preventDefault()
      if (destination === (folder.parentId ?? '')) { onClose(); return }
      if (destination && !destinations.some(item => item.id === destination)) {
        setIssue('Choose an available folder outside this folder and its contents.'); return
      }
      void store.moveFolder(folder.id, destination || null).then(() => {
        const snapshot = store.getSnapshot()
        const current = snapshot.workspace.folders.find(item => item.id === folder.id)
        if (current && (current.parentId ?? '') === destination) onClose()
        else setIssue(snapshot.error ?? 'The move could not be confirmed. Check the folder location before trying again.')
      })
    }}>
      <label className="field">Destination folder<select ref={select} value={destination} disabled={status === 'saving'}
        onChange={event => { setDestination(event.target.value); setIssue('') }}>
        <option value="">Text library</option>
        {destinations.map(item => <option key={item.id} value={item.id}>{folderLabel(workspace.folders, item.id)}</option>)}
      </select></label>
      <p className="muted">Move this folder and its contents. Text writing and unsaved drafts are not saved by this action.</p>
      {issue && <p className="error-copy" role="alert">{issue}</p>}
      <div className="form-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="primary" disabled={status === 'saving'}>{status === 'saving' ? 'Moving…' : 'Move'}</button></div>
    </form>
  </Dialog>
}

export function SettingsPage({ connectGlasses }: { connectGlasses(element: HTMLElement): void }) {
  const { workspace } = useStudio()
  return (
    <>
      <div className="page-heading"><div><span className="eyebrow">YOUR OCULYR ACCOUNT</span><h1>Settings</h1></div></div>
      <div className="settings-grid">
        <AccountSettings />
        <section className="surface"><h2>Library and backups</h2>
          <p className="muted">Save text updates only the text you’re editing; other drafts stay unsaved. Folder changes sync separately. Export a backup before leaving with unsaved writing.</p>
          <div className="form-actions"><button className="secondary" onClick={() => downloadBackup(workspace)}>Export workspace backup</button></div></section>
        <ConnectedGlasses connect={connectGlasses} />
      </div>
    </>
  )
}
