import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowDown, ArrowRight, ArrowUp, Copy, Folder, Glasses, Plus, Search, Star, Trash2 } from 'lucide-react'
import { useStudio } from './context'
import { deleteFolder, deleteText, duplicateText, LOCAL_OWNER, newId, nowIso, reorder, TEXT_TYPE_LABELS } from './model'
import type { StudioScript } from './model'
import { EmptyState, NameDialog, TextTypeIcon } from './components'
import { downloadBackup } from './backup'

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

export function Dashboard({ onCreate }: { onCreate: () => void }) {
  const { workspace } = useStudio()
  const recent = [...workspace.scripts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 3)
  const rehearsed = workspace.scripts.filter(script => script.lastPerformedAt)
    .sort((a, b) => b.lastPerformedAt!.localeCompare(a.lastPerformedAt!)).slice(0, 3)
  return (
    <>
      <section className="studio-hero">
        <span className="eyebrow">YOUR WORDS. YOUR RHYTHM.</span>
        <h1>Ready for your<br /><span>next performance.</span></h1>
        <p>Shape your lyrics, scripts and speeches.<br />Keep the words close. Stay in the moment.</p>
        <div className="hero-actions"><button className="primary" onClick={onCreate}><Plus size={18} />Create a text</button>
          <Link className="text-action" to="/library">Explore your library<ArrowRight size={17} /></Link></div>
        <div className="hero-orbit" aria-hidden="true"><div /><div /><span>In sight.<br />In sync.</span></div>
      </section>
      <div className="stats-grid">
        {[['Texts in library', workspace.scripts.length], ['Total cues', workspace.scripts.reduce((sum, script) => sum + script.cues.length, 0)],
          ['Favourites', workspace.scripts.filter(script => script.favourite).length], ['Setlists', workspace.setlists.length]]
          .map(([label, count]) => <div className="stat-card" key={label}><span>{label}</span><strong>{count}</strong></div>)}
      </div>
      <section className="page-section"><div className="section-heading"><div><span className="eyebrow">PICK UP WHERE YOU LEFT OFF</span><h2>Recently edited</h2></div>
        <Link to="/library">View all<ArrowRight size={16} /></Link></div>
        {recent.length ? <div className="text-grid">{recent.map(script => <TextCard key={script.id} script={script} />)}</div>
          : <EmptyState title="Your library starts here">Create a text to begin.</EmptyState>}
      </section>
      <div className="dashboard-bottom">
        <section className="surface"><div className="section-heading"><h2>Recent rehearsals</h2></div>
          {rehearsed.length ? rehearsed.map(script => <Link className="recent-row" to={`/scripts/${script.id}`} key={script.id}>
            <TextTypeIcon type={script.textType} size={18} /><span>{script.title}</span><ArrowRight size={16} /></Link>)
            : <p className="muted">Complete a playback preview and your rehearsal will appear here.</p>}
        </section>
        <section className="surface connect-panel"><Glasses size={26} /><h2>Your performance, in sight.</h2>
          <p className="muted">No devices connected. Pairing and cloud synchronization arrive with Oculyr Connect.</p>
          <Link to="/settings" className="text-action">Workspace settings<ArrowRight size={16} /></Link></section>
      </div>
    </>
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
            if (window.confirm(`Delete "${script.title}" and its cues? This also removes it from setlists.`)) store.mutate(state => deleteText(state, script.id))
          }}><Trash2 size={14} />Delete</button>
        </div></div>)}</div> : <EmptyState title="No matching texts">Try another search or create a new text.</EmptyState>}
      {dialog && <NameDialog title={dialog.kind === 'new' ? 'New folder' : 'Rename folder'} initial={dialog.name} onClose={() => setDialog(null)}
        onSubmit={name => store.mutate(state => dialog.kind === 'new'
          ? { ...state, folders: [...state.folders, { id: newId(), name, ownerId: LOCAL_OWNER, createdAt: nowIso(), updatedAt: nowIso() }] }
          : { ...state, folders: state.folders.map(item => item.id === dialog.id ? { ...item, name, updatedAt: nowIso() } : item) })} />}
    </>
  )
}

export function CollectionsPage() {
  const { workspace, store } = useStudio()
  const [dialog, setDialog] = useState<{ id?: string; name?: string } | null>(null)
  return (
    <>
      <div className="page-heading"><div><span className="eyebrow">SET THE ORDER. FIND YOUR FLOW.</span><h1>Setlists</h1><p className="muted">Arrange texts for your next performance.</p></div>
        <button className="primary" onClick={() => setDialog({})}><Plus size={18} />New setlist</button></div>
      {!workspace.setlists.length && <EmptyState title="Build your first setlist">Keep the right texts in the right order.</EmptyState>}
      <div className="setlist-grid">{workspace.setlists.map(setlist => (
        <section key={setlist.id} className="surface setlist">
          <div className="section-heading"><h2>{setlist.name}</h2><div className="inline-actions">
            <button className="text-action" aria-label={`Rename setlist ${setlist.name}`} onClick={() => setDialog({ id: setlist.id, name: setlist.name })}>Rename</button>
            <button className="icon-button danger" aria-label={`Delete setlist ${setlist.name}`} onClick={() => {
              if (window.confirm(`Delete setlist "${setlist.name}"? Your texts will be kept.`)) store.mutate(state => ({ ...state, setlists: state.setlists.filter(item => item.id !== setlist.id) }))
            }}><Trash2 size={16} /></button></div></div>
          <ol className="setlist-items">{setlist.items.map((item, index) => (
            <li key={item.id}><span className="item-position">{index + 1}</span>
              <Link to={`/scripts/${item.scriptId}`}>{workspace.scripts.find(script => script.id === item.scriptId)?.title}</Link>
              <div className="inline-actions">
                {([-1, 1] as const).map(direction => <button key={direction} className="icon-button"
                  disabled={index + direction < 0 || index + direction >= setlist.items.length}
                  aria-label={`Move setlist item ${index + 1} ${direction < 0 ? 'up' : 'down'}`}
                  onClick={() => store.mutate(state => ({ ...state, setlists: state.setlists.map(list => list.id === setlist.id
                    ? { ...list, updatedAt: nowIso(), items: reorder(list.items, item.id, index + direction).map((row, position) => ({ ...row, position })) } : list) }))}>
                  {direction < 0 ? <ArrowUp size={15} /> : <ArrowDown size={15} />}</button>)}
                <button className="icon-button danger" aria-label={`Remove setlist item ${index + 1}`} onClick={() =>
                  store.mutate(state => ({ ...state, setlists: state.setlists.map(list => list.id === setlist.id
                    ? { ...list, updatedAt: nowIso(), items: list.items.filter(row => row.id !== item.id).map((row, position) => ({ ...row, position })) } : list) }))}><Trash2 size={15} /></button>
              </div></li>
          ))}</ol>
          {!setlist.items.length && <p className="muted">This setlist is empty.</p>}
          <label className="field">Add a text<select aria-label={`Add text to ${setlist.name}`} value="" onChange={event => {
            const scriptId = event.target.value
            if (scriptId) store.mutate(state => ({ ...state, setlists: state.setlists.map(list => list.id === setlist.id
              ? { ...list, updatedAt: nowIso(), items: [...list.items, { id: newId(), scriptId, position: list.items.length }] } : list) }))
          }}><option value="">Choose a text…</option>{workspace.scripts.map(script => <option key={script.id} value={script.id}>{script.title}</option>)}</select></label>
        </section>
      ))}</div>
      {dialog && <NameDialog title={dialog.id ? 'Rename setlist' : 'New setlist'} initial={dialog.name} onClose={() => setDialog(null)}
        onSubmit={name => store.mutate(state => ({ ...state, setlists: dialog.id
          ? state.setlists.map(list => list.id === dialog.id ? { ...list, name, updatedAt: nowIso() } : list)
          : [...state.setlists, { id: newId(), ownerId: LOCAL_OWNER, name, items: [], createdAt: nowIso(), updatedAt: nowIso() }] }))} />}
    </>
  )
}

export function SettingsPage() {
  const { workspace, store } = useStudio()
  return (
    <>
      <div className="page-heading"><div><span className="eyebrow">MAKE ROOM FOR YOUR PERFORMANCE</span><h1>Workspace settings</h1></div></div>
      <div className="settings-grid">
        <section className="surface"><h2>Local workspace</h2><p className="muted">Texts and settings are stored in this browser, not in Supabase or on your glasses. Browser storage can be cleared or evicted. Keep a backup of important writing.</p>
          <div className="form-actions"><button className="primary" onClick={() => downloadBackup(workspace)}>Export workspace backup</button>
            <button className="secondary" onClick={() => void store.flush()}>Save now</button></div></section>
        <section className="surface"><h2>Oculyr Connect</h2><p className="muted">No devices are paired in this local prototype. Authentication, device approval, and cloud synchronization will be implemented in their own checkpoints.</p></section>
      </div>
    </>
  )
}
