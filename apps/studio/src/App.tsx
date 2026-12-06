import { useState } from 'react'
import type { CSSProperties } from 'react'
import { BrowserRouter, Link, NavLink, Route, Routes, useNavigate } from 'react-router-dom'
import { LayoutDashboard, Library, ListMusic, Settings, Plus, Moon, Sun, Download, RefreshCw } from 'lucide-react'
import { BRAND } from '@oculyr/shared-types'
import { StudioProvider } from './StudioProvider'
import { useStudio } from './context'
import { createText } from './model'
import { downloadBackup } from './backup'
import { CollectionsPage, Dashboard, LibraryPage, SettingsPage } from './pages'
import { Editor } from './Editor'
import './App.css'

const palette = {
  '--brand-obsidian': BRAND.palette.obsidian, '--brand-graphite': BRAND.palette.graphite,
  '--brand-mint': BRAND.palette.neuralMint, '--brand-light': BRAND.palette.pureLight,
  '--brand-slate': BRAND.palette.slate,
} as CSSProperties

const saveLabels = {
  ready: 'Local sample workspace', dirty: 'Unsaved changes', saving: 'Saving…',
  saved: 'Saved locally', error: 'Save needs attention', temporary: 'Temporary · not saved',
}

function Shell() {
  const studio = useStudio()
  const navigate = useNavigate()
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try { return localStorage.getItem('oculyr.studio.theme.v1') === 'light' ? 'light' : 'dark' }
    catch { return 'dark' }
  })
  const [themeIssue, setThemeIssue] = useState('')
  function toggleTheme() {
    const next = theme === 'dark' ? 'light' : 'dark'
    setTheme(next)
    try { localStorage.setItem('oculyr.studio.theme.v1', next); setThemeIssue('') }
    catch { setThemeIssue('Theme is temporary because local storage is unavailable.') }
  }
  function create() {
    const script = createText()
    if (studio.store.mutate(state => ({ ...state, scripts: [script, ...state.scripts] }))) {
      navigate(`/scripts/${script.id}`)
    }
  }
  return (
    <div className="studio-app" data-theme={theme} style={palette}>
      <a className="skip-link" href="#studio-main">Skip to content</a>
      <aside className="studio-sidebar">
        <Link to="/" className="studio-brand" aria-label="Oculyr Studio dashboard">
          <img src="/oculyr-wordmark.webp" alt={BRAND.name} width={384} height={75} />
          <span>STUDIO</span>
        </Link>
        <p className="sidebar-tagline">{BRAND.tagline}</p>
        <nav aria-label="Main navigation">
          <NavLink to="/" end><LayoutDashboard size={19} />Dashboard</NavLink>
          <NavLink to="/library"><Library size={19} />Text library<span className="nav-count">{studio.workspace.scripts.length}</span></NavLink>
          <NavLink to="/setlists"><ListMusic size={19} />Setlists</NavLink>
          <NavLink to="/settings"><Settings size={19} />Settings</NavLink>
        </nav>
        <div className="sidebar-footer"><span className="local-dot" />Local workspace
          <p>Stored in this browser.<br />Not synced to Oculyr Live.</p></div>
      </aside>
      <div className="studio-stage">
        <header className="studio-topbar">
          <div className="workspace-identity"><span className="workspace-avatar">O</span>
            <span>Your workspace<small>Local prototype</small></span></div>
          <div className="topbar-actions">
            <span className={`save-status ${studio.status === 'error' ? 'save-error' : ''}`} role="status" aria-live="polite">
              {saveLabels[studio.status]}
            </span>
            <button className="icon-button" aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme}>
              {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
            </button>
            <button className="primary" onClick={create} disabled={studio.blocked}><Plus size={18} />New text</button>
          </div>
        </header>
        {(studio.error || themeIssue) && <div className="workspace-notice" role="alert">
          <div><strong>{studio.blocked ? 'Workspace unavailable' : 'Keep your edits safe'}</strong>
            <p>{studio.error || themeIssue}</p></div>
          <div className="notice-actions">
            {!studio.blocked && <button className="secondary" onClick={() => downloadBackup(studio.workspace)}><Download size={16} />Export backup</button>}
            {studio.blocked
              ? <button className="secondary" onClick={() => studio.store.useTemporaryWorkspace()}>Use temporary workspace</button>
              : <button className="secondary" onClick={() => void studio.store.flush()}>Retry save</button>}
            <button className="secondary" onClick={() => {
              if (!studio.store.hasUnsavedChanges() || window.confirm('Reload and discard unsaved edits? Export a backup first.')) studio.store.reload()
            }}><RefreshCw size={16} />Reload workspace</button>
          </div>
        </div>}
        <main id="studio-main" tabIndex={-1} className="studio-main">
          {studio.blocked
            ? <div className="empty-state"><h1>Your stored data has not been changed.</h1><p className="muted">Reload it, or explicitly start a temporary workspace using the controls above.</p></div>
            : <Routes>
              <Route path="/" element={<Dashboard onCreate={create} />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/setlists" element={<CollectionsPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/scripts/:id" element={<Editor />} />
              <Route path="*" element={<div className="empty-state"><h1>Page not found</h1><Link to="/">Return to your dashboard</Link></div>} />
            </Routes>}
        </main>
      </div>
    </div>
  )
}

export default function App() {
  return <BrowserRouter><StudioProvider><Shell /></StudioProvider></BrowserRouter>
}
