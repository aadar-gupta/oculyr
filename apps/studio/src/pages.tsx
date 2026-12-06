import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Copy, Folder, Search, Star, Trash2 } from 'lucide-react'
import { useStudio } from './context'
import { deleteFolder, deleteText, duplicateText, newId, nowIso, TEXT_TYPE_LABELS } from './model'
import type { StudioScript } from './model'
import { EmptyState, NameDialog, TextTypeIcon } from './components'
import { downloadBackup } from './backup'
import { AccountSettings } from './AccountSettings'

export function TextCard({ script }: { script: StudioScript }) {
  const { store } = useStudio()
  return (
    <article className="text-card">
      <div className="card-top"><span className="file-icon"><TextTypeIcon type={script.textType} size={22} /></span>
        <button className={`icon-button favourite ${script.favourite ? 'is-favourite' : ''}`}
          aria-label={`${script.favourite ? 'Remove favourite' : 'Mark favourite'} ${script.title}`}
          aria-pressed={script.favourite} onClick={() => store.mutate(state => ({
            ...state, scripts: state.scripts.map(item => item.id === script.id ? { ...item, favourite: !item.favourite, updatedAt: nowIso(), version: item.version + 1 } : item),
          }))}><Star size={18} fill={script.favourite ? 'currentColor' : 'none'} /></button>
      </div>
      <Link to={`/scripts/${script.id}`} className="text-card-link"><h3>{script.title}</h3>
        <p>{script.cues.find(cue => cue.text.trim())?.text || 'An empty canvas for your next performance.'}</p></Link>
      <div className="card-bottom"><span>{TEXT_TYPE_LABELS[script.textType]} · {script.cues.length} cues</span>
        <span className="mode-pill">{script.defaultMode === 'bpm' ? `${script.presets.bpm.bpm} BPM` : script.defaultMode === 'time' ? `${script.presets.time.durationMs / 1000}s / cue` : 'Manual'}</span></div>
      {script.id.startsWith('sample-') && <small className="sample-label">Original local sample</small>}
    </article>
  )
}

export function LibraryPage() {
  const { workspace, store } = useStudio()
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
        <button className="secondary" onClick={() => setDialog({ kind: 'new' })}><Folder size={18} />New folder</button></div>
      <div className="library-toolbar">
        <label className="search-field"><Search size={18} /><input aria-label="Search texts" placeholder="Search titles, descriptions or cues…" value={search} onChange={event => setSearch(event.target.value)} /></label>
        <label className="compact-select">Text type<select aria-label="Filter by text type" value={textType} onChange={event => setTextType(event.target.value)}>
          <option value="all">All types</option><option value="song">Song</option><option value="speech">Speech</option>
        </select></label>
        <label className="compact-select">Folder<select aria-label="Filter by folder" value={folder} onChange={event => setFolder(event.target.value)}>
          <option value="all">All folders</option><option value="none">Unfiled</option>
          {workspace.folders.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <button className={`secondary ${favourites ? 'selected' : ''}`} aria-pressed={favourites} onClick={() => setFavourites(!favourites)}><Star size={16} />Favourites</button>
      </div>
      {workspace.folders.length > 0 && <div className="folder-strip">{workspace.folders.map(item => (
        <div className="folder-chip" key={item.id}><button onClick={() => setFolder(item.id)}><Folder size={16} />{item.name}</button>
          <button aria-label={`Rename folder ${item.name}`} onClick={() => setDialog({ kind: 'rename', id: item.id, name: item.name })}>Rename</button>
          <button className="icon-button" aria-label={`Delete folder ${item.name}`} onClick={() => {
            if (window.confirm(`Delete folder "${item.name}"? Its texts will become unfiled.`)) {
              store.mutate(state => deleteFolder(state, item.id)); if (folder === item.id) setFolder('all')
            }
          }}><Trash2 size={14} /></button></div>
      ))}</div>}
      <h2 className="sr-only">Library texts</h2>
      <div className="section-heading"><span className="muted">{scripts.length} {scripts.length === 1 ? 'text' : 'texts'}</span></div>
      {scripts.length ? <div className="text-grid">{scripts.map(script => <div key={script.id}>
        <TextCard script={script} /><div className="card-management">
          <button className="text-action" aria-label={`Duplicate ${script.title}`} onClick={() => store.mutate(state => duplicateText(state, script.id))}><Copy size={14} />Duplicate</button>
          <button className="text-action danger" aria-label={`Delete ${script.title}`} onClick={() => {
            if (window.confirm(`Delete "${script.title}" and its cues?`)) store.mutate(state => deleteText(state, script.id))
          }}><Trash2 size={14} />Delete</button>
        </div></div>)}</div> : <EmptyState title="No matching texts">Try another search or create a new text.</EmptyState>}
      {dialog && <NameDialog title={dialog.kind === 'new' ? 'New folder' : 'Rename folder'} initial={dialog.name} onClose={() => setDialog(null)}
        onSubmit={name => store.mutate(state => dialog.kind === 'new'
          ? { ...state, folders: [...state.folders, { id: newId(), name, ownerId: store.owner, createdAt: nowIso(), updatedAt: nowIso() }] }
          : { ...state, folders: state.folders.map(item => item.id === dialog.id ? { ...item, name, updatedAt: nowIso() } : item) })} />}
    </>
  )
}

export function SettingsPage() {
  const { workspace, store } = useStudio()
  return (
    <>
      <div className="page-heading"><div><span className="eyebrow">MAKE ROOM FOR YOUR PERFORMANCE</span><h1>Workspace settings</h1></div></div>
      <div className="settings-grid">
        <section className="surface"><h2>{store.kind === 'cloud' ? 'Cloud workspace' : 'Local workspace'}</h2>
          <p className="muted">{store.kind === 'cloud' ? 'Your library is saved to your signed-in account. Pending edits remain in memory until acknowledged by the server. Keep a backup before leaving with save errors.'
            : 'Texts and settings are stored in this browser, not in Supabase or on your glasses. Browser storage can be cleared or evicted. Keep a backup of important writing.'}</p>
          <div className="form-actions"><button className="primary" onClick={() => downloadBackup(workspace)}>Export workspace backup</button>
            <button className="secondary" onClick={() => void store.flush()}>Save now</button></div></section>
        {store.kind === 'cloud' && <AccountSettings />}
        <section className="surface"><h2>Oculyr Connect</h2><p className="muted">No devices are paired. Device approval and Live synchronization are not implemented yet.</p></section>
      </div>
    </>
  )
}
