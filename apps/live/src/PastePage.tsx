import { useEffect, useState } from 'react'
import { ButtonRail, InputTextView, ScrollView, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { useNavigate } from 'react-router-dom'
import { useLive } from './context'
import { LiveButton, LivePage } from './live-theme'
import { usePageHeaderMeasurement } from './page-layout'

export function PastePage() {
  const live = useLive()
  return live.activePath === '/receive/paste' ? <PasteInput key={live.receiveInterrupt} /> : null
}

function PasteInput() {
  const live = useLive()
  const navigate = useNavigate()
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const [input, setInput] = useState('')
  const [now, setNow] = useState(Date.now)
  const cancelReceive = live.cancelReceive
  const active = live.activePath === '/receive/paste'
  const loading = live.receive.phase === 'loading'
  const wait = Math.max(0, Math.ceil((live.receive.cooldownUntil - now) / 1000))
  useEffect(() => {
    if (active && live.receive.script) {
      navigate(`/scripts/${live.receive.script.id}`, { replace: true })
    }
  }, [active, live.receive.script, navigate])
  useEffect(() => {
    function hidden() { if (document.hidden) { setInput(''); cancelReceive() } }
    function leaving() { setInput(''); cancelReceive() }
    document.addEventListener('visibilitychange', hidden); window.addEventListener('pagehide', leaving)
    return () => {
      cancelReceive()
      document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', leaving)
    }
  }, [cancelReceive])
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    function update() {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (document.hidden) return
      const time = Date.now(); setNow(time)
      if (active && live.receive.cooldownUntil > time) timer = setTimeout(update, live.receive.cooldownUntil - time)
    }
    update(); document.addEventListener('visibilitychange', update)
    return () => { if (timer) clearTimeout(timer); document.removeEventListener('visibilitychange', update) }
  }, [active, live.receive.cooldownUntil])
  function receive(value: string) {
    setInput('')
    if (!active || document.hidden || loading || wait > 0 || !live.receiveAvailable) return
    void live.receiveText(value)
  }
  return <LivePage ref={pageRef} headerText="Paste QR" enableSystemBarInset={false}>
    <div className="live-action-shell">
      <ScrollView insetForHeader headerHeight={headerHeight} tabIndex={0} ariaLabel="Paste session QR">
        <div className="live-copy receive-content">
          <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>One-time Studio text QR payload. Not a website URL or account code.</TextView>
          <InputTextView text={input} onTextChange={setInput} hint="QR payload" actionLabel="Receive text"
            showLoader={loading} loadingLabel="Receiving complete text"
            inputProps={{ 'aria-label': 'QR payload', maxLength: 180, autoComplete: 'off', spellCheck: false,
              disabled: !live.receiveAvailable || loading || wait > 0, ...{ 'data-oculyr-primary': '' } }}
            onSend={receive} />
          {loading && <div role="status"><TextView as="p" textStyle={TextStyle.META1}>Receiving complete text…</TextView></div>}
          {(live.receiveIssue || live.receive.error) && <div role="alert"><TextView as="p" textStyle={TextStyle.META1}>{live.receiveIssue ?? live.receive.error}</TextView></div>}
          {wait > 0 && <TextView as="p" textStyle={TextStyle.META1}>Receive cooldown ends at {new Date(live.receive.cooldownUntil).toLocaleTimeString()}.</TextView>}
        </div>
      </ScrollView>
      <div className="live-action-dock"><ButtonRail>
        <LiveButton title="End session" onClick={() => {
          setInput(''); live.endSession()
        }} />
      </ButtonRail></div>
    </div>
  </LivePage>
}
