import { useState } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Settings, Plus, Moon, Sun, Download, RefreshCw, Save } from 'lucide-react'
import { BRAND } from '@oculyr/shared-types'
import { useStudio } from './context'
import { createText } from './model'
import { downloadBackup } from './backup'
import { LibraryPage, SettingsPage } from './pages'
import { Editor } from './Editor'
import { AuthProvider } from './AuthProvider'
import { CloudStudioProvider } from './CloudStudioProvider'
import { useAuth } from './auth-context'
import { AuthFrame, AuthScreens } from './AuthScreens'
import { brandStyle } from './brand-style'
import { Dialog } from './components'
import './App.css'

function Shell() {
  const studio = useStudio()
  const auth = useAuth()
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState(false)
  const [themeIssue, setThemeIssue] = useState('')
  const selectedTheme = studio.preferences?.theme === 'system'
    ? window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
    : studio.preferences?.theme ?? 'dark'
  function toggleTheme() {
    if (!studio.preferences) return
    const next = selectedTheme === 'dark' ? 'light' : 'dark'
    void studio.store.updatePreferences?.({ ...studio.preferences, theme: next })
      .then(() => setThemeIssue(''))
      .catch(() => setThemeIssue('The account theme could not be saved. Check your connection and retry.'))
  }
  function create() {
    const draft = createText(undefined, undefined, undefined, studio.store.owner)
    const script = studio.preferences ? { ...draft, display: studio.preferences.display } : draft
    if (studio.store.mutate(state => ({ ...state, scripts: [script, ...state.scripts] }))) {
      navigate(`/scripts/${script.id}`)
    }
  }
  return (
    <div className="studio-app" data-theme={selectedTheme} data-workspace={studio.store.kind} data-save-state={studio.status} style={brandStyle}>
      <a className="skip-link" href="#studio-main">Skip to content</a>
      <div className="studio-stage">
        <header className="studio-topbar">
          <Link to="/library" className="studio-brand" aria-label="Oculyr Studio library">
            <img src="/oculyr-wordmark.webp" alt={BRAND.name} width={384} height={75} />
            <span>STUDIO</span>
          </Link>
          <div className="topbar-actions">
            <button className="primary" onClick={create} disabled={studio.blocked}><Plus size={18} />New text</button>
            <button className="secondary" onClick={() => void studio.store.flush()}
              title="Save pending text and folder changes to Supabase"
              disabled={studio.blocked || studio.status === 'saving'}><Save size={18} />{studio.status === 'saving' ? 'Saving…' : 'Save changes'}</button>
            <button className="icon-button" aria-label={`Switch to ${selectedTheme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme} disabled={!studio.preferences}>
              {selectedTheme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
            </button>
            <NavLink to="/settings" className="icon-button settings-link" aria-label="Settings" title="Settings">
              <Settings size={20} aria-hidden="true" />
            </NavLink>
          </div>
        </header>
        <aside className="workspace-mode" aria-label="Workspace status">
          <span>Cloud workspace · {auth.user?.email}</span>
          <span role="status">{studio.status === 'saved' ? 'Saved to cloud' : studio.status === 'loading' ? 'Loading account…'
            : studio.status === 'saving' ? 'Saving…' : studio.status === 'dirty' ? 'Unsaved changes' : 'Save needs attention'}</span>
          <button className="text-action" onClick={() => studio.store.hasUnsavedChanges() ? setLeaving(true) : void auth.logout()}>Sign out</button>
        </aside>
        {auth.storageIssue && <aside className="workspace-mode" aria-label="Session storage">Session storage is unavailable. This sign-in may not survive closing the tab.</aside>}
        {auth.message && <aside className="workspace-mode" aria-label="Session notice">{auth.message}</aside>}
        {(studio.error || themeIssue) && <div className="workspace-notice" role="alert">
          <div><strong>{studio.blocked ? 'Workspace unavailable' : 'Keep your edits safe'}</strong>
            <p>{studio.error || themeIssue}</p></div>
          <div className="notice-actions">
            {!studio.blocked && <button className="secondary" onClick={() => downloadBackup(studio.workspace)}><Download size={16} />Export backup</button>}
            {!studio.blocked && <button className="secondary" onClick={() => void studio.store.flush()}>Retry save</button>}
            <button className="secondary" onClick={() => {
              if (!studio.store.hasUnsavedChanges() || window.confirm('Reload and discard unsaved edits? Export a backup first.')) studio.store.reload()
            }}><RefreshCw size={16} />Reload workspace</button>
          </div>
        </div>}
        <main id="studio-main" tabIndex={-1} className="studio-main">
          {studio.blocked
            ? <div className="empty-state"><h1>{studio.status === 'loading' ? 'Loading your account' : 'Cloud workspace unavailable'}</h1>
              <p className="muted">Your library requires Supabase. Check your connection and reload to try again.</p></div>
            : <Routes>
              <Route path="/" element={<Navigate to="/library" replace />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/scripts/:id" element={<Editor />} />
              <Route path="*" element={<div className="empty-state"><h1>Page not found</h1><Link to="/library">Return to your library</Link></div>} />
            </Routes>}
        </main>
        {leaving && <Dialog title="Keep your unsaved writing" onClose={() => setLeaving(false)}>
          <p>Your edits have not all reached the cloud. Export them before leaving or explicitly discard them.</p>
          <div className="form-actions">
            <button className="secondary" onClick={() => downloadBackup(studio.workspace)}>Export backup</button>
            <button className="secondary" onClick={() => setLeaving(false)}>Cancel</button>
            <button className="primary" onClick={() => {
              void auth.logout()
              setLeaving(false)
            }}>Discard and sign out</button>
          </div>
        </Dialog>}
      </div>
    </div>
  )
}

function StudioEntry() {
  const auth = useAuth()
  const location = useLocation()
  if (location.pathname.startsWith('/auth/')) return <AuthScreens key={location.pathname} />
  if (auth.config.kind !== 'configured') return <AuthScreens />
  if (auth.checking) return <AuthFrame title="Verifying your account"><p role="status">Please wait…</p></AuthFrame>
  if (!auth.user) return <Navigate to="/auth/sign-in" replace />
  if (auth.recovery) return <Navigate to="/auth/update-password" replace />
  return <CloudStudioProvider key={`${auth.user.id}:${auth.epoch}`}><Shell /></CloudStudioProvider>
}

export default function App() {
  return <BrowserRouter><AuthProvider><StudioEntry /></AuthProvider></BrowserRouter>
}
