import { useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ConnectedDevice } from '@oculyr/shared-types'
import { ConnectContext } from './connect-context'
import type { ConnectStore } from './connect-store'
import { Dialog } from './components'

function Seen({ value }: { value: string | null }) {
  return value ? <time dateTime={value}>{new Date(value).toLocaleString()}</time> : <>Never seen</>
}
const labels = { pending: 'Approved — awaiting exchange', paired: 'Paired', expired: 'Expired', revoked: 'Revoked' }

function AccountConnectSettings({ store }: { store: ConnectStore }) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot)
  const [code, setCode] = useState('')
  const reviewButton = useRef<HTMLButtonElement>(null)
  const [now, setNow] = useState(Date.now)
  const [editing, setEditing] = useState<{ device: ConnectedDevice; kind: 'rename' | 'revoke' } | null>(null)
  const [name, setName] = useState('')
  useEffect(() => {
    if (!store.getSnapshot().loaded) void store.refresh()
    return () => store.dismissReview()
  }, [store])
  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | undefined
    function visibility() {
      if (timer) clearInterval(timer)
      timer = undefined
      if (!document.hidden) {
        setNow(Date.now())
        if (state.candidate || state.cooldownUntil > Date.now()) timer = setInterval(() => setNow(Date.now()), 1000)
      }
    }
    visibility()
    document.addEventListener('visibilitychange', visibility)
    return () => { if (timer) clearInterval(timer); document.removeEventListener('visibilitychange', visibility) }
  }, [state.candidate, state.cooldownUntil])
  const wait = Math.max(0, Math.ceil((state.cooldownUntil - now) / 1000))
  const disabled = state.busy || wait > 0
  const expired = state.candidate !== null && now >= Date.parse(state.candidate.expiresAt)
  const feedback = <>
    {state.error && <p className="error-copy" role="alert">{state.error}</p>}
    {wait > 0 && <p role="status">Connect cooldown: {wait} seconds remaining.</p>}
  </>
  return <section className="surface connect-settings" aria-label="Oculyr Connect" aria-busy={state.busy}>
    <h2>Oculyr Connect</h2>
    <p className="muted">Approve only a code displayed on your own intended device. Approval grants access to your library and permission to save text timing defaults.</p>
    <form onSubmit={event => { event.preventDefault(); void store.lookup(code) }}>
      <label className="field">Device pairing code
        <input autoComplete="off" spellCheck={false} autoCapitalize="characters" maxLength={16} required
          value={code} placeholder="ABCD-EF23" onChange={event => { setCode(event.target.value); store.dismissReview() }} />
      </label>
      <div className="form-actions"><button ref={reviewButton} className="primary" disabled={disabled || !code.trim()}>Review device</button></div>
    </form>
    {!state.candidate && !editing && feedback}
    {state.message && <p role="status">{state.message}</p>}
    <div className="connect-heading"><h3>Your devices</h3>
      <button className="secondary" disabled={disabled} onClick={() => void store.refresh()}>Refresh devices</button></div>
    <p className="muted">Paired does not mean online. Status and last seen reflect the last successful server response; use Refresh to check again.</p>
    {state.busy && <p role="status">Working with Connect…</p>}
    {state.stale && <p role="status">Showing previously fetched device metadata. Refresh failed.</p>}
    {!state.loaded && !state.busy && <p>Device list has not been loaded. Refresh to retry.</p>}
    {state.loaded && !state.devices.length && <p>No devices approved for this account.</p>}
    <ul className="connect-devices">
      {state.devices.map(device => <li key={device.id}>
        <h3>{device.name}</h3>
        <p><strong>{labels[device.state]}</strong></p>
        <p className="muted">Last seen: <Seen value={device.lastSeenAt} /></p>
        {device.revokedAt && <p className="muted">Revoked: <Seen value={device.revokedAt} /></p>}
        <div className="form-actions">
          <button className="secondary" disabled={disabled || device.state === 'revoked'} aria-label={`Rename ${device.name}`}
            onClick={() => { setName(device.name); setEditing({ device, kind: 'rename' }) }}>Rename</button>
          <button className="secondary danger" disabled={disabled || device.state === 'revoked'} aria-label={`Revoke ${device.name}`}
            onClick={() => setEditing({ device, kind: 'revoke' })}>Revoke</button>
        </div>
      </li>)}
    </ul>
    {state.nextCursor && <><p className="muted">More devices are available. This is a partial list.</p>
      <button className="secondary" disabled={disabled} onClick={() => void store.refresh(true)}>Load more devices</button></>}
    {state.candidate && <Dialog title="Approve this device?" returnFocus={reviewButton} onClose={() => store.dismissReview()}>
      <p><strong>{state.candidate.name}</strong> is requesting access to your library and permission to save text timing defaults.</p>
      <p className="muted">Expires: <Seen value={state.candidate.expiresAt} /></p>
      <p>Confirm this is the device showing your code. A device name alone does not verify its identity.</p>
      {expired && <p role="alert" className="error-copy">Pairing expired. Start a new pairing on the device.</p>}
      {feedback}
      <div className="form-actions"><button className="secondary" onClick={() => store.dismissReview()}>Cancel</button>
        <button className="primary" disabled={disabled || expired} onClick={() => { void store.approve().then(ok => { if (ok) setCode('') }) }}>Approve device</button></div>
    </Dialog>}
    {editing && <Dialog title={editing.kind === 'rename' ? 'Rename device' : 'Revoke device?'} onClose={() => setEditing(null)}>
      <form onSubmit={event => {
        event.preventDefault()
        void (editing.kind === 'rename' ? store.rename(editing.device.id, name) : store.revoke(editing.device.id))
          .then(ok => { if (ok) setEditing(null) })
      }}>
        {editing.kind === 'rename' ? <label className="field">Device name
          <input autoFocus required maxLength={200} value={name} onChange={event => setName(event.target.value)} />
        </label> : <p>Revoke <strong>{editing.device.name}</strong>? This blocks future authorized requests. It cannot erase texts already downloaded for offline use. The device must pair again to regain access.</p>}
        {feedback}
        <div className="form-actions"><button className="secondary" type="button" onClick={() => setEditing(null)}>Cancel</button>
          <button className={editing.kind === 'rename' ? 'primary' : 'secondary danger'} disabled={disabled || (editing.kind === 'rename' && !name.trim())}>
            {editing.kind === 'rename' ? 'Save device name' : 'Confirm revocation'}</button></div>
      </form>
    </Dialog>}
  </section>
}

export function ConnectSettings() {
  const store = useContext(ConnectContext)
  return store ? <AccountConnectSettings store={store} /> : <section className="surface">
    <h2>Oculyr Connect</h2><p className="muted">Device approval requires a verified cloud account. Use the cloud workspace and sign in. Local writing is not synced to devices.</p>
  </section>
}
