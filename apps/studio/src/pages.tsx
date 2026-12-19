import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Folder, Search, Star, Trash2 } from 'lucide-react'
import { useStudio } from './context'
import { newId, nowIso, TEXT_TYPE_LABELS } from './model'
import type { StudioScript } from './model'
import { EmptyState, NameDialog, TextTypeIcon } from './components'
import { downloadBackup } from './backup'
import { AccountSettings } from './AccountSettings'
import { ConnectedGlasses } from './GlassesControls'

export function TextCard({ script }: { script: StudioScript }) {
  const { store, status } = useStudio()
  return (
    <article className="text-card">
      <div className="card-top"><span className="file-icon"><TextTypeIcon type={script.textType} size={22} /></span>
        <button className={`icon-button favourite ${script.favourite ? 'is-favourite' : ''}`}
          aria-label={`${script.favourite ? 'Remove favourite' : 'Mark favourite'} ${script.title}`}
          disabled={status === 'saving'}
          aria-pressed={script.favourite} onClick={() => store.mutate(state => ({
            ...state, scripts: state.scripts.map(item => item.id === script.id ? { ...item, favourite: !item.favourite, updatedAt: nowIso(), version: item.version + 1 } : item),
          }))}><Star size={18} fill={script.favourite ? 'currentColor' : 'none'} /></button>
      </div>
      <Link to={`/scripts/${script.id}`} className="text-card-link"><h3>{script.title}</h3>
        <p>{script.cues.find(cue => cue.text.trim())?.text || 'An empty canvas for your next performance.'}</p></Link>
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
  const { workspace, store, status } = useStudio()
  const [search, setSearch] = useState('')
  const [folder, setFolder] = useState('all')
  const [textType, setTextType] = useState('all')
  const [favourites, setFavourites] = useState(false)
  const [dialog, setDialog] = useState<{ kind: 'new' | 'rename'; id?: string; name?: string } | null>(null)
  const scripts = workspace.scripts.filter(script =>
    (textType === 'all' || script.textType === textType) &&
    (!favourites || script.favourite) && (folder === 'all' || (folder === 'none' ? script.folderId === null : script.folderId === folder))
    && `${script.title} ${script.description} ${script.cues.map(cue => cue.text).join(' ')}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  return (
    <>
      <div className="page-heading"><div><span className="eyebrow">ALL YOUR WORDS, ONE PLACE</span><h1>Text library</h1><p className="muted">Write it once. Make it yours.</p></div>
        <button className="secondary" disabled={status === 'saving'} onClick={() => setDialog({ kind: 'new' })}><Folder size={18} />New folder</button></div>
      <div className="library-toolbar">
        <label className="search-field"><Search size={18} /><input aria-label="Search texts" placeholder="Search titles, descriptions or cues…" value={search} onChange={event => setSearch(event.target.value)} /></label>
        <label className="compact-select">Text type<select aria-label="Filter by text type" value={textType} onChange={event => setTextType(event.target.value)}>
          <option value="all">All types</option><option value="song">Song</option><option value="speech">Speech</option>
        </select></label>
        <label className="compact-select">Folder<select aria-label="Filter by folder" value={folder} onChange={event => setFolder(event.target.value)}>
          <option value="all">All</option><option value="none">No folder</option>
          {workspace.folders.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <button className={`secondary ${favourites ? 'selected' : ''}`} aria-pressed={favourites} onClick={() => setFavourites(!favourites)}><Star size={16} />Favourites</button>
      </div>
      {workspace.folders.length > 0 && <div className="folder-strip">{workspace.folders.map(item => (
        <div className="folder-chip" key={item.id}><button onClick={() => setFolder(item.id)}><Folder size={16} />{item.name}</button>
          <button aria-label={`Rename folder ${item.name}`} disabled={status === 'saving'} onClick={() => setDialog({ kind: 'rename', id: item.id, name: item.name })}>Rename</button>
          <button aria-label={`Save folder ${item.name}`} disabled={status === 'saving'} onClick={() => void store.saveFolder(item.id)}>Save folder</button>
          <button className="icon-button" aria-label={`Delete folder ${item.name}`} disabled={status === 'saving'} onClick={() => {
            if (window.confirm(`Delete folder "${item.name}"? Its texts will have no folder.`)) {
              void store.removeFolder(item.id); if (folder === item.id) setFolder('all')
            }
          }}><Trash2 size={14} /></button></div>
      ))}</div>}
      <h2 className="sr-only">Library texts</h2>
      <div className="section-heading"><span className="muted">{scripts.length} {scripts.length === 1 ? 'text' : 'texts'}</span></div>
      {scripts.length ? <div className="text-grid">{scripts.map(script => <div key={script.id}>
        <TextCard script={script} /><div className="card-management">
          <button className="text-action danger" aria-label={`Delete ${script.title}`} disabled={status === 'saving'} onClick={() => {
            if (window.confirm(`Delete "${script.title}" and its cues?`)) void store.removeText(script.id)
          }}><Trash2 size={14} />Delete</button>
        </div></div>)}</div> : <EmptyState title="No matching texts">Try another search or create a new text.</EmptyState>}
      {dialog && <NameDialog title={dialog.kind === 'new' ? 'New folder' : 'Rename folder'} initial={dialog.name} onClose={() => setDialog(null)}
        onSubmit={name => {
          const id = dialog.id ?? newId()
          const changed = store.mutate(state => dialog.kind === 'new'
            ? { ...state, folders: [...state.folders, { id, name, ownerId: store.owner, createdAt: nowIso(), updatedAt: nowIso() }] }
            : { ...state, folders: state.folders.map(item => item.id === id ? { ...item, name, updatedAt: nowIso() } : item) })
          if (changed) void store.saveFolder(id)
          return changed
        }} />}
    </>
  )
}

export function SettingsPage({ connectGlasses }: { connectGlasses(element: HTMLElement): void }) {
  const { workspace } = useStudio()
  return (
    <>
      <div className="page-heading"><div><span className="eyebrow">YOUR OCULYR ACCOUNT</span><h1>Account and workspace settings</h1></div></div>
      <div className="settings-grid">
        <section className="surface"><h2>Cloud workspace</h2>
          <p className="muted">Save each text from its editor to update your Supabase library. Saving one text never saves drafts in other texts. Folder actions synchronize independently. Keep a backup before leaving with unsaved changes.</p>
          <div className="form-actions"><button className="primary" onClick={() => downloadBackup(workspace)}>Export workspace backup</button></div></section>
        <AccountSettings />
        <ConnectedGlasses connect={connectGlasses} />
      </div>
    </>
  )
}
