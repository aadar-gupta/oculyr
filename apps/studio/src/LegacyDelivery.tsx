import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import type { RefObject } from 'react'
import type { SendStore } from './send-store'
import { HandoffContext } from './handoff-context'
import { Dialog } from './components'

function Delivery({ scriptId, sender, returnFocus }: {
  scriptId: string; sender: SendStore; returnFocus: RefObject<HTMLElement | null>
}) {
  const state = useSyncExternalStore(sender.subscribe, sender.getSnapshot)
  const [open, setOpen] = useState(false)
  const [now, setNow] = useState(Date.now)
  const receipt = state.receipts.find(value => value.scriptId === scriptId)
  const disabled = state.busy !== null || state.cooldownUntil > now
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      clearTimeout(timer)
      if (document.hidden) return
      sender.expire()
      const current = Date.now(); setNow(current)
      const deadlines = [state.cooldownUntil, receipt?.state === 'ready' ? Date.parse(receipt.expiresAt) : 0].filter(time => time > current)
      if (deadlines.length) timer = setTimeout(update, Math.min(...deadlines) - current)
    }
    update()
    document.addEventListener('visibilitychange', update)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', update) }
  }, [sender, state.cooldownUntil, receipt])
  useEffect(() => () => sender.dismiss(), [sender, scriptId])
  if (!receipt && !open) return null
  return <>
    <button className="secondary" onClick={() => setOpen(true)}>Manage legacy delivery</button>
    {open && <Dialog title="Legacy delivery" returnFocus={returnFocus} onClose={() => { sender.dismiss(); setOpen(false) }}>
      <p>New texts are opened from the connected glasses’ saved library. This panel only manages an earlier session delivery.</p>
      {state.error && <p role="alert" className="error-copy">{state.error}</p>}
      {state.notice && <p role="status">{state.notice}</p>}
      {receipt && <section aria-label="Unresolved legacy delivery">
        <h3>{receipt.title}</h3>
        <p>{receipt.state === 'ready' ? 'Waiting for Live — last checked' : 'Delivery status unknown — check status'}</p>
        <p>Saved version {receipt.version}. Receive window ends <time dateTime={receipt.expiresAt}>{new Date(receipt.expiresAt).toLocaleString()}</time>.</p>
        <p>Cancellation cannot recall text already downloaded by Live. An unavailable response does not confirm receipt or playback.</p>
        <div className="form-actions">
          <button className="secondary" disabled={disabled} onClick={() => { void sender.manage(receipt.id, 'status') }}>Check status</button>
          <button className="secondary danger" disabled={disabled} onClick={() => { void sender.manage(receipt.id, 'cancel') }}>Cancel delivery</button>
        </div>
      </section>}
    </Dialog>}
  </>
}
export function LegacyDelivery(props: { scriptId: string; returnFocus: RefObject<HTMLElement | null> }) {
  const sender = useContext(HandoffContext)
  return sender ? <Delivery {...props} sender={sender} /> : null
}
