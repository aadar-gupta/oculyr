import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { useAuth } from './auth-context'

export function EmailChoice({ checked, onChange, disabled }: {
  checked: boolean; onChange: (value: boolean) => void; disabled: boolean
}) {
  return <label className="email-choice">
    <input type="checkbox" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
    Email me notifications, promotions and product updates.
  </label>
}

export function EmailConsent() {
  const { config, controller, epoch, user } = useAuth()
  const [client] = useState(() => {
    if (!user || !controller || config.kind !== 'configured') throw new Error('Verified account required')
    return createClient(config.url, config.key, { accessToken: () => controller.tokenFor(user.id, epoch) })
  })
  const owner = user?.id
  const [saved, setSaved] = useState<boolean | null>(null)
  const [choice, setChoice] = useState(false)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!owner) return
    let active = true
    void Promise.resolve(client.rpc('email_consent', { expected_owner: owner })).then(({ data, error }) => {
      if (!active) return
      if (error || typeof data !== 'boolean') throw new Error()
      setSaved(data); setChoice(data)
    }).catch(() => { if (active) setMessage('Email preference unavailable.') })
    return () => { active = false }
  }, [attempt, client, owner])

  async function save() {
    if (pending || !owner) return
    setPending(true); setMessage('')
    try {
      const { data, error } = await client.rpc('email_consent', { expected_owner: owner, new_choice: choice })
      if (error || data !== choice) throw new Error()
      setSaved(choice); setMessage('Email preference saved.')
    } catch {
      setSaved(null); setMessage('Could not confirm your preference. Check it before trying again.')
    } finally { setPending(false) }
  }

  return <div className="account-section">
    <h3>Email preferences</h3>
    {saved !== null && <>
      <EmailChoice checked={choice} disabled={pending} onChange={value => { setChoice(value); setMessage('') }} />
      <p className="muted">Verification and password reset emails are always available.</p>
      <button type="button" className="secondary" disabled={pending || saved === choice} onClick={() => void save()}>Save email preference</button>
    </>}
    <p role="status">{message || (saved === null ? 'Loading email preference…' : '')}</p>
    {saved === null && message && <button className="secondary" onClick={() => { setMessage(''); retry(attempt + 1) }}>Check preference</button>}
  </div>
}
