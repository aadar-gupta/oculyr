import { useRef, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from './auth-context'

export function DeleteAccount() {
  const auth = useAuth()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const busy = useRef(false)

  async function remove(password: string) {
    const { user, controller, epoch, config } = auth
    if (!user || !controller || config.kind !== 'configured' || busy.current) return
    busy.current = true
    setPending(true); setMessage('')
    // Reauthentication must never replace the workspace session or persist a second login.
    const proof = createClient(config.url, config.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'oculyr.delete' },
      global: { fetch: (input, init) => fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(15000) }) },
    })
    let dispatched = false
    let deleted = false
    try {
      const { data, error } = await proof.auth.signInWithPassword({ email: user.email, password })
      if (error || !data.user?.email_confirmed_at || data.user.id !== user.id) {
        setMessage('Could not verify your current password. Check it and try again.')
        return
      }
      await controller.tokenFor(user.id, epoch)
      if (!form.current) return
      dispatched = true
      const result = await proof.rpc('delete_own_account', { expected_owner: user.id })
      if (result.error || result.data !== true) throw new Error()
      deleted = true
      const current = controller.getSnapshot()
      if (current.epoch === epoch && current.user?.id === user.id) {
        await auth.logout()
        if (!controller.getSnapshot().user) controller.invalidate('Account permanently deleted.')
      }
    } catch {
      setMessage(dispatched
        ? 'Deletion could not be confirmed. Check your connection and sign in again before retrying.'
        : 'Unable to verify your account. Check your connection and try again.')
    } finally {
      if (!deleted) void proof.auth.signOut({ scope: 'local' }).catch(() => {})
      busy.current = false
      setPending(false)
    }
  }

  return <div className="account-section">
    {!open ? <button className="secondary danger" onClick={() => setOpen(true)}>Delete account</button> :
      <form ref={form} onSubmit={event => {
        event.preventDefault()
        const field = event.currentTarget.elements.namedItem('currentPassword') as HTMLInputElement
        void remove(field.value)
        field.value = ''
      }}>
        <h3 className="danger">Delete your account?</h3>
        <p><strong>You will permanently lose everything in this account. This cannot be undone.</strong></p>
        <p>All texts, folders, settings and glasses connections will be deleted. Unsaved drafts will be lost. Export anything you want to keep first.</p>
        <p>Deletion cannot erase copies already downloaded to glasses or exported elsewhere.</p>
        <label className="field">Current password<input type="password" name="currentPassword" required
          maxLength={128} autoComplete="current-password" disabled={pending} /></label>
        {message && <p role="alert">{message}</p>}
        <div className="form-actions">
          <button className="secondary" type="button" disabled={pending} onClick={() => { setMessage(''); setOpen(false) }}>Cancel</button>
          <button className="secondary danger" type="submit" disabled={pending}>{pending ? 'Deleting…' : 'Permanently delete account'}</button>
        </div>
      </form>}
  </div>
}
