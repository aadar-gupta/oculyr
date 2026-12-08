import { useContext, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { Send } from 'lucide-react'
import { cueLengthIssues, MAX_CUE_CHARACTERS, normalizeSessionCode } from '@oculyr/shared-types'
import { HandoffContext } from './handoff-context'
import type { SendReceipt, SendStore } from './send-store'
import { Dialog } from './components'
import { useStudio } from './context'

const labels = {
  ready: 'Waiting for Live — last checked',
  consumed: 'One-time delivery consumed — playback not confirmed',
  cancelled: 'Delivery cancelled',
  expired: 'Receive window expired',
  unknown: 'Delivery status unknown — check status',
}
function TextSender({ scriptId, sender }: { scriptId: string; sender: SendStore }) {
  const { workspace } = useStudio()
  const state = useSyncExternalStore(sender.subscribe, sender.getSnapshot)
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [entryIssue, setEntryIssue] = useState('')
  const [cancel, setCancel] = useState<SendReceipt | null>(null)
  const [now, setNow] = useState(Date.now)
  const button = useRef<HTMLButtonElement>(null)
  const codeInput = useRef<HTMLInputElement>(null)
  const codeId = useId()
  const current = workspace.scripts.find(script => script.id === scriptId)
  const receipts = state.receipts.filter(receipt => receipt.scriptId === scriptId)
  const cancellation = receipts.find(receipt => receipt.id === cancel?.id && ['ready', 'unknown'].includes(receipt.state))
  const tooLong = current ? cueLengthIssues(current.cues).length > 0 : false
  const busy = state.busy !== null
  const cooling = state.cooldownUntil > now
  let validCode = false
  try { normalizeSessionCode(code); validCode = true } catch { /* Keep raw input for correction, never guess. */ }
  function close() {
    sender.dismiss()
    setCode(''); setCancel(null); setOpen(false)
  }
  useEffect(() => () => { sender.dismiss() }, [sender, scriptId])
  useEffect(() => { if (open) codeInput.current?.focus() }, [open])
  useEffect(() => {
    if (open && !busy && document.activeElement === document.body) codeInput.current?.focus()
  }, [open, busy])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (!open || document.hidden) return
      sender.expire()
      const time = Date.now(); setNow(time)
      const deadlines = [state.cooldownUntil, ...state.receipts
        .filter(receipt => receipt.scriptId === scriptId && receipt.state === 'ready')
        .map(receipt => Date.parse(receipt.expiresAt))].filter(deadline => deadline > time)
      if (deadlines.length) timer = setTimeout(update, Math.min(...deadlines) - time)
    }
    function hidden() {
      if (document.hidden) { sender.dismiss(); setCode(''); setCancel(null); setOpen(false) }
      else update()
    }
    function leaving() { sender.dismiss(); setCode(''); setCancel(null); setOpen(false) }
    update()
    document.addEventListener('visibilitychange', hidden); window.addEventListener('pagehide', leaving)
    return () => {
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', leaving)
    }
  }, [sender, open, scriptId, state.cooldownUntil, state.receipts])
  return <>
    <div className="text-send-action"><button ref={button} className="primary" disabled={busy} onClick={() => {
      const fields = button.current?.closest('main')?.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')
      if (fields && [...fields].some(field => !field.checkValidity() || field.getAttribute('aria-invalid') === 'true')) {
        setEntryIssue('Correct the highlighted editor fields before sending.')
        return
      }
      setEntryIssue('')
      sender.expire(); setCode(''); setCancel(null); setNow(Date.now()); setOpen(true)
    }}><Send size={17} />Send to Live</button>
    {entryIssue && <p role="alert" className="error-copy">{entryIssue}</p>}</div>
    {open && <Dialog title="Send to Live" returnFocus={button} onClose={close}>
      <div className="text-send-content" aria-busy={busy}>
        <p>Start a session in Live, then enter its code here. Save and send saves only this text before sending its confirmed version.</p>
        <p className="muted">Display settings stay in Live. A delivery failure does not undo a successful save. Closing this popup does not cancel a delivery already sent.</p>
        {state.error && <p role="alert" className="error-copy">{state.error}</p>}
        {state.savedVersion !== null && <p className="muted">Captured text saved as version {state.savedVersion}.</p>}
        {cooling && <p role="status">Session cooldown: try after {new Date(state.cooldownUntil).toLocaleTimeString()}.</p>}
        {busy && <p role="status">{state.busy === 'save' ? 'Saving this text…'
          : state.busy === 'lookup' ? 'Finding Live session…'
            : state.busy === 'send' ? 'Sending saved text…'
              : state.busy === 'status' ? 'Checking delivery status…' : 'Cancelling undelivered text…'}</p>}
        <form onSubmit={event => {
          event.preventDefault()
          if (!validCode || busy || cooling) return
          const submitted = code
          setCode('')
          void sender.send(scriptId, submitted)
        }}>
          <p><strong>{current?.title}</strong>{current && <> · {current.cues.length} cues</>}</p>
          <label className="field" htmlFor={codeId}>Live session code
            <input ref={codeInput} id={codeId} type="text" inputMode="text" autoComplete="off"
              autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={64}
              placeholder="ABC 234 XYZ" value={code} disabled={busy}
              aria-describedby={`${codeId}-help`} onChange={event => setCode(event.target.value)} />
          </label>
          <p id={`${codeId}-help`} className="muted">Nine letters and numbers, with or without the spaces. Enter only the code shown by your intended Live session.</p>
          {tooLong && <p className="error-copy">Lines over {MAX_CUE_CHARACTERS} characters can be saved, but must be split before sending to Live.</p>}
          <div className="form-actions"><button type="submit" className="primary"
            disabled={!validCode || busy || cooling}>Save and send</button></div>
        </form>
        {receipts.some(receipt => receipt.state === 'unknown') && <p className="muted">
          Keep uncertain deliveries for status or cancellation. To send again, start a fresh session in Live and enter its new code.
        </p>}
        <ul className="handoff-receipts">{receipts.map(receipt => <li key={receipt.id}
          aria-label={`${receipt.title}, version ${receipt.version}`}>
          <h3>{receipt.title}</h3><p>{labels[receipt.state]}</p>
          <p>Saved version {receipt.version} · Expires <time dateTime={receipt.expiresAt}>{new Date(receipt.expiresAt).toLocaleString()}</time>.</p>
          {receipt.state === 'consumed' && <p>Studio cannot recall delivered text or stop offline playback. End the session in Live.</p>}
          {['ready', 'unknown'].includes(receipt.state) && <div className="form-actions">
            <button className="secondary" disabled={busy || cooling} onClick={() => { void sender.manage(receipt.id, 'status') }}>Check status</button>
            <button className="secondary danger" disabled={busy || cooling} onClick={() => setCancel(receipt)}>Cancel delivery</button>
          </div>}
        </li>)}</ul>
        {cancellation && <section aria-label="Confirm delivery cancellation">
          <h3>Cancel undelivered text?</h3>
          <p>Cancel the pending delivery of <strong>{cancellation.title}</strong>? This cannot recall text already consumed by Live.</p>
          <div className="form-actions">
            <button className="secondary" onClick={() => setCancel(null)}>Keep delivery</button>
            <button className="secondary danger" disabled={busy || cooling} onClick={() => {
              void sender.manage(cancellation.id, 'cancel').then(ok => { if (ok) setCancel(null) })
            }}>Confirm cancellation</button>
          </div>
        </section>}
      </div>
    </Dialog>}
  </>
}
export function TextSend({ scriptId }: { scriptId: string }) {
  const sender = useContext(HandoffContext)
  return sender ? <TextSender key={scriptId} scriptId={scriptId} sender={sender} /> : null
}
