import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject } from 'react'
import type { GlassesDevice } from '@oculyr/shared-types'
import { normalizeSessionCode } from '@oculyr/shared-types'
import { Dialog } from './components'
import { useGlasses } from './glasses-context'
import { sessionCodeEntry } from './session-code-input'

function useGlassesTime() {
  const { store, state } = useGlasses()
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      clearTimeout(timer)
      if (document.hidden) return
      store.expire()
      const current = Date.now(); setNow(current)
      const deadlines = [state.cooldownUntil, state.candidate ? Date.parse(state.candidate.expiresAt) : 0].filter(value => value > current)
      if (deadlines.length) timer = setTimeout(update, Math.min(...deadlines) - current)
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', update) }
  }, [store, state.cooldownUntil, state.candidate])
  return { store, state, cooling: state.cooldownUntil > now, disabled: state.busy !== null || state.cooldownUntil > now }
}
function Feedback() {
  const { state, cooling } = useGlassesTime()
  return <>
    {state.error && <p className="error-copy" role="alert">{state.error}</p>}
    {state.notice && <p role="status">{state.notice}</p>}
    {state.busy && <p className="muted" role="status">{
      state.busy === 'lookup' ? 'Finding connection request…' : state.busy === 'approve' ? 'Approving account access…'
        : state.busy === 'status' ? 'Checking approval status…' : state.busy === 'devices' ? 'Loading connected glasses…'
          : state.busy === 'rename' ? 'Saving glasses name…' : 'Revoking connection…'
    }</p>}
    {cooling && <p className="muted">Try again after {new Date(state.cooldownUntil).toLocaleTimeString()}.</p>}
  </>
}
export function GlassesDialog({ onClose, returnFocus }: {
  onClose(): void; returnFocus: RefObject<HTMLElement | null>
}) {
  const { store, state, disabled } = useGlassesTime()
  const [code, setCode] = useState('')
  const [revokeFor, setRevokeFor] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const approvalHeading = useRef<HTMLHeadingElement>(null)
  const wasApproval = useRef(Boolean(state.approval))
  const selection = useRef<number | null>(null)
  const codeId = useId()
  let valid = false
  try { normalizeSessionCode(code); valid = true } catch { /* Invalid symbols remain editable. */ }
  useEffect(() => {
    input.current?.focus()
    window.addEventListener('popstate', onClose)
    window.addEventListener('pagehide', onClose)
    return () => {
      store.dismiss()
      window.removeEventListener('popstate', onClose)
      window.removeEventListener('pagehide', onClose)
    }
  }, [store, onClose])
  useLayoutEffect(() => {
    if (selection.current !== null) {
      input.current?.setSelectionRange(selection.current, selection.current); selection.current = null
    }
  }, [code])
  useLayoutEffect(() => {
    const pending = Boolean(state.approval)
    if (pending !== wasApproval.current) {
      if (pending) approvalHeading.current?.focus()
      else input.current?.focus()
    }
    wasApproval.current = pending
  }, [state.approval])
  function edit(value: string, caret: number) {
    const entry = sessionCodeEntry(value, caret)
    selection.current = entry.caret
    store.clearReview(); setCode(entry.value)
  }
  return <Dialog title="Connect glasses" wide onClose={onClose} returnFocus={returnFocus}>
    <div className="glasses-content" aria-busy={state.busy !== null}>
      <p>Choose Connect glasses in Live, then enter the code shown by your intended glasses. Looking up a code does not approve access or save any texts.</p>
      <Feedback />
      {state.approval ? <section aria-label="Current glasses approval" className="glasses-approval">
        <h3 ref={approvalHeading} tabIndex={-1}>{state.approval.device ? 'Account access approved' : 'Approval outcome unknown'}</h3>
        <p>{state.approval.device ? 'Waiting for the glasses to complete the connection.'
          : 'Approval may still complete. Check its status before connecting another pair; it will not be submitted again.'}</p>
        <div className="form-actions">
          <button className="secondary" disabled={disabled} onClick={() => { void store.checkApproval() }}>Check approval status</button>
          <button className="secondary" disabled={disabled} onClick={() => { void store.refresh() }}>Refresh connected glasses</button>
          {state.approval.device && <button className="secondary danger" disabled={disabled}
            onClick={() => setRevokeFor(state.approval!.device!.id)}>Revoke pending connection</button>}
        </div>
        {state.approval.device && revokeFor === state.approval.device.id && <section aria-label="Confirm pending revocation">
          <p>Revoke this account connection? It may already have completed on the glasses. Already downloaded offline text cannot be recalled.</p>
          <div className="form-actions">
            <button className="secondary" onClick={() => setRevokeFor(null)}>Keep connection</button>
            <button className="primary" disabled={disabled} onClick={() => {
              void store.revoke(revokeFor).then(success => { if (success) setRevokeFor(null) })
            }}>Confirm revoke</button>
          </div>
        </section>}
      </section> : <>
        <form onSubmit={event => {
          event.preventDefault()
          if (valid && !disabled) void store.lookup(code)
        }}>
          <label className="field" htmlFor={codeId}>Glasses connection code
            <input id={codeId} ref={input} className="session-code-input" value={code}
              autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={64}
              placeholder="ABC 234 XYZ" aria-describedby={`${codeId}-help`} disabled={state.busy === 'approve'}
              onChange={event => edit(event.target.value, event.target.selectionStart ?? event.target.value.length)}
              onKeyDown={event => {
                const start = event.currentTarget.selectionStart ?? 0
                if (start !== event.currentTarget.selectionEnd || event.altKey || event.ctrlKey || event.metaKey) return
                if (event.key === 'Backspace' && start > 0 && code[start - 1] === ' ') {
                  event.preventDefault(); edit(code.slice(0, start - 2) + code.slice(start), start - 2)
                } else if (event.key === 'Delete' && code[start] === ' ') {
                  event.preventDefault(); edit(code.slice(0, start) + code.slice(start + 2), start)
                }
              }} />
          </label>
          <p id={`${codeId}-help`} className="muted">Nine letters and numbers. Codes expire in ten minutes. Do not enter codes from strangers.</p>
          <div className="form-actions"><button type="submit" className="secondary" disabled={!valid || disabled}>Look up glasses</button></div>
        </form>
        {state.candidate && <section className="glasses-approval" aria-label="Review glasses access">
          <h3>Review account access</h3>
          <p><strong>{state.candidate.name}</strong> requested a connection. A device name is not proof of identity.</p>
          <p>Approving gives these glasses read-only access to <strong>all saved files and folders in this account</strong>, not just the open text. Unsaved drafts are not included.</p>
          <p>The glasses browser remembers a revocable account credential. Revoke lost or shared glasses here. Revocation stops future reads but cannot erase text already downloaded for offline playback.</p>
          <p className="muted">Request expires <time dateTime={state.candidate.expiresAt}>{new Date(state.candidate.expiresAt).toLocaleTimeString()}</time>.</p>
          <div className="form-actions">
            <button type="button" className="secondary" disabled={disabled} onClick={() => { store.clearReview(); input.current?.focus() }}>Change code</button>
            <button type="button" className="primary" disabled={disabled} onClick={() => { void store.approve(); setCode('') }}>Approve account access</button>
          </div>
        </section>}
      </>}
    </div>
  </Dialog>
}

const states = { pending: 'Approved — waiting for glasses', connected: 'Connected — authorized',
  expired: 'Connection window expired', revoked: 'Revoked' }
function GlassesRow({ device, refreshFocus }: { device: GlassesDevice; refreshFocus: RefObject<HTMLButtonElement | null> }) {
  const { store, state, disabled } = useGlassesTime()
  const [action, setAction] = useState<'rename' | 'revoke' | null>(null)
  const [name, setName] = useState(device.name)
  const rename = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { if (action === 'rename') input.current?.focus() }, [action])
  return <li className="glasses-device" aria-label={device.name}>
    <div><h3>{device.name}</h3><p>{states[device.state]}</p>
      <p className="muted">Last seen: {device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString() : 'Never'}</p></div>
    {device.state !== 'revoked' && <div className="form-actions">
      <button ref={rename} className="secondary" disabled={disabled} onClick={() => { setName(device.name); setAction('rename') }}>Rename glasses</button>
      <button className="secondary danger" disabled={disabled} onClick={() => setAction('revoke')}>Revoke glasses</button>
    </div>}
    {action === 'rename' && <Dialog title="Rename glasses" returnFocus={rename} onClose={() => setAction(null)}>
      <form onSubmit={event => {
        event.preventDefault()
        void store.rename(device.id, name).then(success => { if (success) setAction(null) })
      }}>
        <label className="field">Glasses name<input ref={input} required maxLength={200} value={name} onChange={event => setName(event.target.value)} /></label>
        {state.error && <p role="alert" className="error-copy">{state.error}</p>}
        <div className="form-actions"><button type="button" className="secondary" onClick={() => setAction(null)}>Cancel</button>
          <button type="submit" className="primary" disabled={disabled || !name.trim()}>Save glasses name</button></div>
      </form>
    </Dialog>}
    {action === 'revoke' && <Dialog title="Revoke glasses access" returnFocus={refreshFocus} onClose={() => setAction(null)}>
      <p>Revoke <strong>{device.name}</strong>? These glasses will no longer be able to read your account’s library. Already downloaded offline text cannot be recalled.</p>
      {state.error && <p role="alert" className="error-copy">{state.error}</p>}
      <div className="form-actions"><button className="secondary" onClick={() => setAction(null)}>Cancel</button>
        <button className="primary" disabled={disabled} onClick={() => {
          void store.revoke(device.id).then(success => { if (success) setAction(null) })
        }}>Confirm revoke</button></div>
    </Dialog>}
  </li>
}
export function ConnectedGlasses({ connect }: { connect(element: HTMLElement): void }) {
  const { store, state, disabled } = useGlassesTime()
  const refresh = useRef<HTMLButtonElement>(null)
  return <section className="surface glasses-settings" aria-labelledby="connected-glasses-heading">
    <h2 id="connected-glasses-heading">Connected glasses</h2>
    <p className="muted">Connections belong to your account, not to an individual text. Status reflects the last successful check; connected means authorized, not confirmed online. Opening a saved text on the glasses does not save Studio drafts.</p>
    <div className="form-actions">
      <button className="primary" onClick={event => connect(event.currentTarget)}>Connect glasses to account</button>
      <button ref={refresh} className="secondary" disabled={disabled} onClick={() => { void store.refresh() }}>Refresh connected glasses</button>
      <button className="secondary" disabled={disabled || !state.nextCursor} onClick={() => { void store.refresh(true) }}>Load more glasses</button>
    </div>
    <Feedback />
    {state.approval && <section className="glasses-approval" aria-label="Unresolved glasses approval">
      <h3>Current approval needs attention</h3>
      <p>Check whether the glasses completed connection. Closing the code dialog did not cancel approval.</p>
      <div className="form-actions"><button className="secondary" disabled={disabled} onClick={() => { void store.checkApproval() }}>Check approval status</button>
        <button className="secondary" onClick={event => connect(event.currentTarget)}>Review current approval</button></div>
    </section>}
    {!state.loaded && <p className="muted">Refresh to load your saved connections.</p>}
    {state.loaded && !state.devices.length && <p>No glasses are connected to this account.</p>}
    <ul className="glasses-devices">{state.devices.map(device => <GlassesRow key={device.id} device={device} refreshFocus={refresh} />)}</ul>
    {state.nextCursor && <p className="muted">More connections are available. Load the next page to see them.</p>}
  </section>
}
