import { useState } from 'react'
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { Settings, Plus, Moon, Sun, Download, RefreshCw } from 'lucide-react'
import { BRAND } from '@oculyr/shared-types'
import { StudioProvider } from './StudioProvider'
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
  const cloud = studio.store.kind === 'cloud'
  const navigate = useNavigate()
  const [leaving, setLeaving] = useState<'logout' | 'switch' | null>(null)
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try { return localStorage.getItem('oculyr.studio.theme.v1') === 'light' ? 'light' : 'dark' }
    catch { return 'dark' }
  })
  const [themeIssue, setThemeIssue] = useState('')
  const selectedTheme = cloud && studio.preferences ? studio.preferences.theme === 'system'
    ? window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark' : studio.preferences.theme : theme
  function toggleTheme() {
    const next = selectedTheme === 'dark' ? 'light' : 'dark'
    if (cloud && studio.preferences) {
      void studio.store.updatePreferences?.({ ...studio.preferences, theme: next })
        .catch(() => setThemeIssue('The account theme could not be saved. Check your connection and retry.'))
      return
    }
    setTheme(next)
    try { localStorage.setItem('oculyr.studio.theme.v1', next); setThemeIssue('') }
    catch { setThemeIssue('Theme is temporary because local storage is unavailable.') }
  }
  function create() {
    const draft = createText(undefined, undefined, undefined, studio.store.owner)
    const script = cloud && studio.preferences ? { ...draft, display: studio.preferences.display } : draft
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
            <button className="icon-button" aria-label={`Switch to ${selectedTheme === 'dark' ? 'light' : 'dark'} theme`} onClick={toggleTheme}>
              {selectedTheme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
            </button>
            <NavLink to="/settings" className="icon-button settings-link" aria-label="Settings" title="Settings">
              <Settings size={20} aria-hidden="true" />
            </NavLink>
          </div>
        </header>
        <aside className="workspace-mode" aria-label="Workspace status">
          <span>{cloud ? `Cloud workspace · ${auth.user?.email}` : 'Local workspace · Stored in this browser · Not synced to Oculyr Live'}</span>
          {cloud && <span role="status">{studio.status === 'saved' ? 'Saved to cloud' : studio.status === 'loading' ? 'Loading account…'
            : studio.status === 'saving' ? 'Saving…' : studio.status === 'dirty' ? 'Unsaved changes' : 'Save needs attention'}</span>}
          {!cloud && auth.config.kind === 'unconfigured' && <span>Cloud sign-in is not configured for this build.</span>}
          {!cloud && auth.config.kind === 'configured' && <button className="text-action" onClick={() => {
            if (!studio.store.hasUnsavedChanges() || window.confirm('Leave the local workspace? Export any unsaved edits first.')) {
              auth.setLocal(false); navigate('/library')
            }
          }}>Use cloud workspace</button>}
          {cloud && <>
            <button className="text-action" onClick={() => studio.store.hasUnsavedChanges() ? setLeaving('switch') : auth.setLocal(true)}>Use local workspace</button>
            <button className="text-action" onClick={() => studio.store.hasUnsavedChanges() ? setLeaving('logout') : void auth.logout()}>Sign out</button>
          </>}
        </aside>
        {auth.storageIssue && cloud && <aside className="workspace-mode" aria-label="Session storage">Session storage is unavailable. This sign-in may not survive closing the tab.</aside>}
        {auth.message && cloud && <aside className="workspace-mode" aria-label="Session notice">{auth.message}</aside>}
        {(studio.error || themeIssue) && <div className="workspace-notice" role="alert">
          <div><strong>{studio.blocked ? 'Workspace unavailable' : 'Keep your edits safe'}</strong>
            <p>{studio.error || themeIssue}</p></div>
          <div className="notice-actions">
            {!studio.blocked && <button className="secondary" onClick={() => downloadBackup(studio.workspace)}><Download size={16} />Export backup</button>}
            {studio.blocked && !cloud
              ? <button className="secondary" onClick={() => studio.store.useTemporaryWorkspace()}>Use temporary workspace</button>
              : !studio.blocked && <button className="secondary" onClick={() => void studio.store.flush()}>Retry save</button>}
            <button className="secondary" onClick={() => {
              if (!studio.store.hasUnsavedChanges() || window.confirm('Reload and discard unsaved edits? Export a backup first.')) studio.store.reload()
            }}><RefreshCw size={16} />Reload workspace</button>
          </div>
        </div>}
        <main id="studio-main" tabIndex={-1} className="studio-main">
          {studio.blocked
            ? cloud ? <div className="empty-state"><h1>{studio.status === 'loading' ? 'Loading your account' : 'Cloud workspace unavailable'}</h1>
              <p className="muted">Cloud errors never substitute local samples. Your separate local writing is unchanged.</p></div>
              : <div className="empty-state"><h1>Your stored data has not been changed.</h1><p className="muted">Reload it, or explicitly start a temporary workspace using the controls above.</p></div>
            : <Routes>
              <Route path="/" element={<Navigate to="/library" replace />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/setlists" element={<Navigate to="/library" replace />} />
              <Route path="/dashboard" element={<Navigate to="/library" replace />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/scripts/:id" element={<Editor />} />
              <Route path="*" element={<div className="empty-state"><h1>Page not found</h1><Link to="/library">Return to your library</Link></div>} />
            </Routes>}
        </main>
        {leaving && <Dialog title="Keep your unsaved writing" onClose={() => setLeaving(null)}>
          <p>Your edits have not all reached the cloud. Export them before leaving or explicitly discard them.</p>
          <div className="form-actions">
            <button className="secondary" onClick={() => downloadBackup(studio.workspace)}>Export backup</button>
            <button className="secondary" onClick={() => setLeaving(null)}>Cancel</button>
            <button className="primary" onClick={() => {
              if (leaving === 'logout') void auth.logout()
              else auth.setLocal(true)
              setLeaving(null)
            }}>Discard and {leaving === 'logout' ? 'sign out' : 'switch'}</button>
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
  if (auth.local || auth.config.kind === 'unconfigured') return <StudioProvider><Shell /></StudioProvider>
  if (auth.config.kind === 'invalid') return <AuthScreens />
  if (auth.checking) return <AuthFrame title="Verifying your account"><p role="status">Please wait…</p></AuthFrame>
  if (!auth.user) return <Navigate to="/auth/sign-in" replace />
  if (auth.recovery) return <Navigate to="/auth/update-password" replace />
  return <CloudStudioProvider key={`${auth.user.id}:${auth.epoch}`}><Shell /></CloudStudioProvider>
}

export default function App() {
  return <BrowserRouter><AuthProvider><StudioEntry /></AuthProvider></BrowserRouter>
}
