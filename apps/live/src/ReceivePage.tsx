import { useEffect, useRef, useState } from 'react'
import { ButtonRail, ScrollView, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import { useNavigate } from 'react-router-dom'
import { useLive } from './context'
import { LiveButton, LivePage } from './live-theme'
import { QrScanner, cameraScanSupported } from './qr-scanner'
import type { CameraState } from './qr-scanner'
import { boundedNavigation } from './live-navigation'
import { usePageHeaderMeasurement } from './page-layout'

export function ReceivePage() {
  const live = useLive()
  const navigate = useNavigate()
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const video = useRef<HTMLVideoElement>(null)
  const scanner = useRef<QrScanner | null>(null)
  const receivingHere = useRef(false)
  const [camera, setCamera] = useState<CameraState>('stopped')
  const [cameraIssue, setCameraIssue] = useState('')
  const [now, setNow] = useState(Date.now)
  const script = live.receive.script
  const supported = cameraScanSupported()
  const loading = live.receive.phase === 'loading'
  const wait = Math.max(0, Math.ceil((live.receive.cooldownUntil - now) / 1000))
  const active = live.activePath === '/'
  const receiveText = live.receiveText
  const cancelReceive = live.cancelReceive

  useEffect(() => {
    if (!video.current || script || !live.receiveAvailable) return
    const instance = new QrScanner(video.current, payload => {
      if (document.hidden || window.location.pathname !== '/') return
      receivingHere.current = true
      setCameraIssue('')
      void receiveText(payload)
    }, setCameraIssue, setCamera)
    scanner.current = instance
    return () => { instance.dispose(); scanner.current = null }
  }, [script, live.receiveAvailable, receiveText])
  useEffect(() => {
    if (!active || loading) scanner.current?.stop()
  }, [active, loading])
  useEffect(() => { scanner.current?.stop() }, [live.receiveInterrupt])
  useEffect(() => {
    if (active && script && receivingHere.current) {
      receivingHere.current = false
      navigate(`/scripts/${script.id}`, { replace: true })
    }
  }, [active, script, navigate])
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
  useEffect(() => {
    return () => { cancelReceive() }
  }, [cancelReceive])
  function end() {
    scanner.current?.stop(); receivingHere.current = false; setCameraIssue('')
    live.endSession()
  }
  return <LivePage ref={pageRef} headerText={script ? 'Session ready' : 'Receive text'} enableSystemBarInset={false}>
    <div className="live-action-shell">
      <ScrollView insetForHeader headerHeight={headerHeight} tabIndex={0} ariaLabel={script ? 'Received session' : 'Receive text'}>
        <div className="live-copy receive-content">
          {script ? <>
            <TextView as="h2" textStyle={TextStyle.BODY2_EMPHASIZED}>{script.title}</TextView>
            <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
              {script.textType === 'song' ? 'Song' : 'Speech'} · {script.cues.length} cues
            </TextView>
            <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>Complete text loaded</TextView>
            <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
              Session only. Reloading or closing loses this text.
            </TextView>
          </> : <>
            <div className="receive-camera" role="img" aria-label="QR scanner view">
              <video ref={video} className="receive-video" muted playsInline aria-hidden="true" hidden={camera === 'stopped'} />
              {camera === 'stopped' && <TextView textStyle={TextStyle.LABEL} textColor={TextColor.SECONDARY}>STUDIO QR</TextView>}
            </div>
            <div role="status" aria-live="polite">
              <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                {loading ? 'Receiving complete text…' : camera === 'requesting' ? 'Requesting camera permission…'
                  : camera === 'scanning' ? 'Scanning locally. Frames are not uploaded.'
                    : !supported ? 'Camera scanning unavailable here. Use Paste QR.' : 'One saved text. No account or library connection.'}
              </TextView>
            </div>
          </>}
          {(live.receiveIssue || live.receive.error || cameraIssue) && <div role="alert">
            <TextView as="p" textStyle={TextStyle.META1}>{live.receiveIssue ?? live.receive.error ?? cameraIssue}</TextView>
          </div>}
          {wait > 0 && <TextView as="p" textStyle={TextStyle.META1}>Receive cooldown ends at {new Date(live.receive.cooldownUntil).toLocaleTimeString()}.</TextView>}
        </div>
      </ScrollView>
      <div className="live-action-dock"><ButtonRail>
        {script ? <>
          <LiveButton data-oculyr-primary="" title="Open text" onClick={() => navigate(`/scripts/${script.id}`, boundedNavigation())} />
          <LiveButton title="End session" onClick={end} />
        </> : <>
          <LiveButton data-oculyr-primary={supported ? '' : undefined} title={camera === 'stopped' ? 'Start camera' : 'Stop camera'}
            disabled={!live.receiveAvailable || !supported || loading || wait > 0} onClick={() => {
              if (scanner.current?.active) scanner.current.stop()
              else { setCameraIssue(''); void scanner.current?.start() }
            }} />
          <LiveButton data-oculyr-primary={!supported ? '' : undefined} title="Paste QR" disabled={!live.receiveAvailable || loading}
            onClick={() => { scanner.current?.stop(); navigate('/receive/paste', boundedNavigation()) }} />
          {loading && <LiveButton title="End session" onClick={end} />}
        </>}
      </ButtonRail></div>
    </div>
  </LivePage>
}
