import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Send } from 'lucide-react'
import { cueLengthIssues, MAX_CUE_CHARACTERS, normalizeSessionCode } from '@oculyr/shared-types'
import { HandoffContext } from './handoff-context'
import type { SendStore } from './send-store'
import { sessionCodeEntry } from './session-code-input'
import { Dialog } from './components'
import { useStudio } from './context'

const labels = {
  ready: 'Waiting for Live — last checked',
  unknown: 'Delivery status unknown — check status',
}
function TextSender({ scriptId, sender }: { scriptId: string; sender: SendStore }) {
  const { workspace } = useStudio()
  const state = useSyncExternalStore(sender.subscribe, sender.getSnapshot)
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [entryIssue, setEntryIssue] = useState('')
  const [now, setNow] = useState(Date.now)
  const button = useRef<HTMLButtonElement>(null)
  const codeInput = useRef<HTMLInputElement>(null)
  const selection = useRef<number | null>(null)
  const codeId = useId()
  const current = workspace.scripts.find(script => script.id === scriptId)
  const receipts = state.receipts.filter(receipt => receipt.scriptId === scriptId)
  const receipt = receipts[0]
  const tooLong = current ? cueLengthIssues(current.cues).length > 0 : false
  const busy = state.busy !== null
  const cooling = state.cooldownUntil > now
  let validCode = false
  try { normalizeSessionCode(code); validCode = true } catch { /* Keep raw input for correction, never guess. */ }
  function close() {
    sender.dismiss()
    setCode(''); setOpen(false)
  }
  function updateCode(value: string, caret: number) {
    const entry = sessionCodeEntry(value, caret)
    selection.current = entry.caret
    setCode(entry.value)
  }
  useLayoutEffect(() => {
    if (selection.current !== null) {
      codeInput.current?.setSelectionRange(selection.current, selection.current)
      selection.current = null
    }
  }, [code])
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
      if (document.hidden) { sender.dismiss(); setCode(''); setOpen(false) }
      else update()
    }
    function leaving() { sender.dismiss(); setCode(''); setOpen(false) }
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
      sender.expire(); setCode(''); setNow(Date.now()); setOpen(true)
    }}><Send size={17} />Send to Live</button>
    {entryIssue && <p role="alert" className="error-copy">{entryIssue}</p>}</div>
    {open && <Dialog title="Send to Live" wide returnFocus={button} onClose={close}>
      <div className="text-send-content" aria-busy={busy}>
        <p>Start a session in Live and enter its code. Sending saves this text first.</p>
        <p className="muted">Display settings stay in Live. Closing this popup does not cancel a pending delivery.</p>
        {state.error && <p role="alert" className="error-copy">{state.error}</p>}
        {state.notice && <p role="status">{state.notice}</p>}
        {state.savedVersion !== null && <p className="muted">Captured text saved as version {state.savedVersion}.</p>}
        {cooling && <p role="status">Session cooldown: try after {new Date(state.cooldownUntil).toLocaleTimeString()}.</p>}
        {busy && <p role="status">{state.busy === 'save' ? 'Saving this text…'
          : state.busy === 'lookup' ? 'Finding Live session…'
            : state.busy === 'send' ? 'Sending saved text…'
              : state.busy === 'status' ? 'Checking delivery status…' : 'Cancelling undelivered text…'}</p>}
        <form onSubmit={event => {
          event.preventDefault()
          if (!validCode || busy || cooling || receipt) return
          const submitted = code
          setCode('')
          void sender.send(scriptId, submitted)
        }}>
          <p><strong>{current?.title}</strong>{current && <> · {current.cues.length} cues</>}</p>
          <div className="session-code-row"><label className="field" htmlFor={codeId}>Live session code
            <input ref={codeInput} id={codeId} type="text" inputMode="text" autoComplete="off"
              autoCapitalize="characters" autoCorrect="off" spellCheck={false} maxLength={64}
              className="session-code-input" placeholder="ABC 234 XYZ" value={code} disabled={busy || !!receipt}
              aria-describedby={`${codeId}-help`} onChange={event => {
                updateCode(event.target.value, event.target.selectionStart ?? event.target.value.length)
              }} onKeyDown={event => {
                const input = event.currentTarget
                const start = input.selectionStart ?? 0
                if (start !== input.selectionEnd || event.altKey || event.ctrlKey || event.metaKey) return
                if (event.key === 'Backspace' && start > 0 && code[start - 1] === ' ') {
                  event.preventDefault()
                  updateCode(code.slice(0, start - 2) + code.slice(start), start - 2)
                } else if (event.key === 'Delete' && code[start] === ' ') {
                  event.preventDefault()
                  updateCode(code.slice(0, start) + code.slice(start + 2), start)
                }
              }} />
          </label>
          <button type="submit" className="primary session-send-button" aria-label="Send to Live" title="Send to Live"
            disabled={!validCode || busy || cooling || !!receipt}><Send size={24} aria-hidden="true" /></button></div>
          <p id={`${codeId}-help`} className="muted">Nine letters and numbers, with or without the spaces. Enter only the code shown by your intended Live session.</p>
          {tooLong && <p className="error-copy">Lines over {MAX_CUE_CHARACTERS} characters can be saved, but must be split before sending to Live.</p>}
        </form>
        {receipt?.state === 'unknown' && <p className="muted">
          Check or cancel this delivery before sending another. An unknown outcome does not confirm receipt.
        </p>}
        <ul className="handoff-receipts">{receipt && <li key={receipt.id}
          aria-label={`${receipt.title}, version ${receipt.version}`}>
          <h3>Current delivery</h3><p>{receipt.state === 'ready' ? labels.ready : labels.unknown}</p>
          <p>Saved version {receipt.version} · Expires <time dateTime={receipt.expiresAt}>{new Date(receipt.expiresAt).toLocaleString()}</time>.</p>
          {['ready', 'unknown'].includes(receipt.state) && <div className="form-actions">
            <button className="secondary" disabled={busy || cooling} onClick={() => { void sender.manage(receipt.id, 'status') }}>Check status</button>
            <button className="secondary danger" disabled={busy || cooling} onClick={() => {
              void sender.manage(receipt.id, 'cancel')
            }}>Cancel delivery</button>
          </div>}
        </li>}</ul>
      </div>
    </Dialog>}
  </>
}
export function TextSend({ scriptId }: { scriptId: string }) {
  const sender = useContext(HandoffContext)
  return sender ? <TextSender key={scriptId} scriptId={scriptId} sender={sender} /> : null
}
