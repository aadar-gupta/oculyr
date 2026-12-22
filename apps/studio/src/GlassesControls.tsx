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
  const reviewHeading = useRef<HTMLHeadingElement>(null)
  const step = state.approval ? 'approval' : state.candidate ? 'review' : 'code'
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
    if (step === 'approval') approvalHeading.current?.focus()
    else if (step === 'review') reviewHeading.current?.focus()
    else input.current?.focus()
  }, [step])
  function edit(value: string, caret: number) {
    const entry = sessionCodeEntry(value, caret)
    selection.current = entry.caret
    store.clearReview(); setCode(entry.value)
  }
  return <Dialog title="Connect glasses" wide onClose={onClose} returnFocus={returnFocus}>
    <div className="glasses-content" aria-busy={state.busy !== null}>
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
      </section> : state.candidate ? <section className="glasses-approval" aria-label="Review glasses access">
        <h3 ref={reviewHeading} tabIndex={-1}>Review account access</h3>
        <p><strong>{state.candidate.name}</strong> requested a connection. A device name is not proof of identity.</p>
        <p>Allow read-only access to <strong>all saved files and folders in this account</strong>. Unsaved drafts are not included, and approval does not save them.</p>
        <p>Live remembers this connection until disconnected or revoked. Revoke lost or shared glasses in Settings. Revocation stops future reads, not text already downloaded for offline playback.</p>
        <p className="muted">Request expires <time dateTime={state.candidate.expiresAt}>{new Date(state.candidate.expiresAt).toLocaleTimeString()}</time>.</p>
        <div className="form-actions">
          <button type="button" className="secondary" disabled={disabled} onClick={() => store.clearReview()}>Change code</button>
          <button type="button" className="primary" disabled={disabled} onClick={() => { void store.approve(); setCode('') }}>Approve account access</button>
        </div>
      </section> : <>
        <p>In Live, choose <strong>Connect glasses</strong> and enter its code here. You’ll review access before approving; lookup never saves texts or grants access.</p>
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
          <p id={`${codeId}-help`} className="muted">Nine letters and numbers, valid for ten minutes. Only use a code from your own Live screen.</p>
          <div className="form-actions"><button type="submit" className="secondary" disabled={!valid || disabled}>Look up glasses</button></div>
        </form>
      </>}
    </div>
  </Dialog>
}

const states = { pending: 'Approved — waiting for glasses', connected: 'Connected — authorized',
  expired: 'Connection window expired', revoked: 'Revoked' }
function GlassesRow({ device, refreshFocus, onRevoked }: {
  device: GlassesDevice; refreshFocus: RefObject<HTMLButtonElement | null>; onRevoked(id: string): void
}) {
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
          void store.revoke(device.id).then(success => { if (success) onRevoked(device.id) })
        }}>Confirm revoke</button></div>
    </Dialog>}
  </li>
}
export function ConnectedGlasses({ connect }: { connect(element: HTMLElement): void }) {
  const { store, state, disabled } = useGlassesTime()
  const refresh = useRef<HTMLButtonElement>(null)
  const [revokedId, setRevokedId] = useState<string | null>(null)
  useEffect(() => { if (revokedId) refresh.current?.focus() }, [revokedId])
  const visibleDevices = state.devices.filter(device => device.state !== 'revoked')
  return <section className="surface glasses-settings" aria-labelledby="connected-glasses-heading">
    <h2 id="connected-glasses-heading">Connected glasses</h2>
    <p className="muted">Manage read-only access to your saved library. Connected means authorized at the last check, not necessarily online. Studio drafts stay unsaved until you choose Save text.</p>
    <div className="form-actions">
      <button className="primary" onClick={event => connect(event.currentTarget)}>Connect glasses to account</button>
      <button ref={refresh} className="secondary" disabled={disabled} onClick={() => { void store.refresh() }}>Refresh connected glasses</button>
      {state.nextCursor && <button className="secondary" disabled={disabled} onClick={event => {
        const restoreFocus = document.activeElement === event.currentTarget
        void store.refresh(true).then(() => {
          if (restoreFocus && !store.getSnapshot().nextCursor) refresh.current?.focus()
        })
      }}>Load more glasses</button>}
    </div>
    <Feedback />
    {state.approval && <section className="glasses-approval" aria-label="Unresolved glasses approval">
      <h3>Current approval needs attention</h3>
      <p>Check whether the glasses completed connection. Closing the code dialog did not cancel approval.</p>
      <div className="form-actions"><button className="secondary" disabled={disabled} onClick={() => { void store.checkApproval() }}>Check approval status</button>
        <button className="secondary" onClick={event => connect(event.currentTarget)}>Review current approval</button></div>
    </section>}
    {!state.loaded && <p className="muted">Refresh to load your saved connections.</p>}
    {state.loaded && !visibleDevices.length && <p>No glasses are connected to this account.</p>}
    {visibleDevices.length > 0 && <ul className="glasses-devices">{visibleDevices.map(device => <GlassesRow key={device.id} device={device} refreshFocus={refresh} onRevoked={setRevokedId} />)}</ul>}
  </section>
}
