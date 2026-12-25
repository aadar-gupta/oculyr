import { DeleteAccount } from './DeleteAccount'
import { EmailConsent } from './EmailConsent'
import { useState } from 'react'
import { useStudio } from './context'
import { useAuth } from './auth-context'

export function AccountSettings() {
  const { store, profile, preferences } = useStudio()
  const auth = useAuth()
  const [name, setName] = useState(profile?.displayName ?? '')
  const [theme, setTheme] = useState(preferences?.theme ?? 'system')
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  return <section className="surface"><h2>Your account</h2><p className="muted">{auth.user?.email}</p>
    <form onSubmit={event => {
      event.preventDefault()
      if (!preferences) return
      setPending(true); setMessage('')
      void (async () => {
        await store.updateProfile?.(name.trim())
        await store.updatePreferences?.({ ...preferences, theme })
        setMessage('Account settings saved.')
      })().catch(() => setMessage('Account settings could not be saved. Check your connection and retry.')).finally(() => setPending(false))
    }}>
      <label className="field">Display name<input maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
      <label className="field">Account theme<select value={theme} onChange={event => setTheme(event.target.value as typeof theme)}>
        <option value="system">System</option><option value="dark">Dark</option><option value="light">Light</option></select></label>
      <div className="form-actions"><button className="primary" disabled={pending}>Save account settings</button></div>
      {message && <p role="status">{message}</p>}
    </form>
    <p className="muted">Use Forgot password on the sign-in screen to reset your password. Signing out clears the in-memory workspace; issued access tokens remain valid until server expiry.</p>
    <EmailConsent key={`email-${auth.epoch}`} />
    <DeleteAccount key={`delete-${auth.epoch}`} />
  </section>
}
