import { useState } from 'react'
import type { DisplayPreferences } from '@oculyr/shared-types'
import { useStudio } from './context'
import { useAuth } from './auth-context'

export function AccountSettings() {
  const { store, profile, preferences } = useStudio()
  const auth = useAuth()
  const [name, setName] = useState(profile?.displayName ?? '')
  const [theme, setTheme] = useState(preferences?.theme ?? 'system')
  const [layout, setLayout] = useState(preferences?.display.layout ?? 'current-next')
  const [size, setSize] = useState(preferences?.display.textSize ?? 'large')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  return <section className="surface"><h2>Your account</h2><p className="muted">{auth.user?.email}</p>
    <form onSubmit={event => {
      event.preventDefault()
      if (!preferences) return
      setPending(true); setMessage('')
      void (async () => {
        await store.updateProfile?.(name.trim())
        await store.updatePreferences?.({ ...preferences, theme, display: { ...preferences.display, layout, textSize: size } })
        setMessage('Account settings saved.')
      })().catch(() => setMessage('Account settings could not be saved. Check your connection and retry.')).finally(() => setPending(false))
    }}>
      <label className="field">Display name<input maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
      <label className="field">Account theme<select value={theme} onChange={event => setTheme(event.target.value as typeof theme)}>
        <option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option></select></label>
      <label className="field">Default cue layout<select value={layout} onChange={event => setLayout(event.target.value as DisplayPreferences['layout'])}>
        <option value="current">Current cue</option><option value="current-next">Current + next</option><option value="previous-current-next">Previous + current + next</option></select></label>
      <label className="field">Default text size<select value={size} onChange={event => setSize(event.target.value as DisplayPreferences['textSize'])}>
        <option value="small">Small</option><option value="medium">Medium</option><option value="large">Large</option></select></label>
      <div className="form-actions"><button className="primary" disabled={pending}>Save account settings</button></div>
      {message && <p role="status">{message}</p>}
    </form>
    <p className="muted">To change your password, request a recovery link from the sign-in screen. Signing out removes this browser's private workspace; previously issued access tokens expire on the server's schedule.</p>
  </section>
}
