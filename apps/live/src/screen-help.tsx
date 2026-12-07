import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { useLocation } from 'react-router-dom'
import { HelpContext } from './help-context'
import { useLive } from './context'
import { HelpPopup } from './HelpPopup'

export function useScreenHelp() {
  const live = useLive()
  const location = useLocation()
  const { timing } = useContext(HelpContext)
  const [openFor, setOpenFor] = useState<string | null>(null)
  const trigger = useRef<ButtonHandle>(null)
  const restore = useRef(false)
  const open = openFor === location.key
  const path = location.pathname
  const script = live.scriptFor(path.split('/')[2])
  const stage = timing.path === path ? timing.stage : location.search.includes('input=tap') ? 'tap' : 'dial'
  let title = live.receive.script ? 'Current session' : 'Receive text'
  let body = live.receive.script
    ? 'Open the received text to choose synchronization. Home preserves it. End session stops playback and clears this text and its adjustments. Reloading or closing loses the session.'
    : 'Generate a QR from the saved text in Studio. Start camera scans locally in supporting browsers; camera access is unsupported inside glasses web apps. Paste QR accepts the payload locally, never an arbitrary URL. A used or uncertain QR needs replacement.'
  if (path === '/settings') {
    title = 'Display settings'
    body = 'Choose how your cues appear: arrangement, size, alignment, colour and indicators. Changes last for this session and do not change your saved tracks.'
  } else if (path === '/receive/paste') {
    title = 'Paste QR'
    body = 'Paste a Studio text QR payload and receive once. The payload is cleared before loading. Interrupted or uncertain delivery needs a fresh Studio QR. No account or library connection is created.'
  } else if (script && path.endsWith('/timing')) {
    if (stage === 'advanced') {
      title = 'Timing options'
      body = 'Enter exact BPM or seconds. BPM rounds to a whole number; beats per cue may be fractional. Start offset skips into the text; zero starts at the beginning. Count-in is optional. All changes stay in this session and are cleared by End session.'
    } else if (stage === 'tap') {
      title = 'Tap sync'
      body = 'Tap steadily at least four times. Your latest taps determine the average tempo or duration. Confirm a valid result with the checkmark, or reset and try again.'
    } else if (stage === 'options') {
      title = 'Timing actions'
      body = 'Continue starts playback with the current value. Tap sync measures a tempo or duration. Advanced opens exact timing, beats, offset and count-in. Done returns to the dial without starting playback.'
    } else {
      title = script.textType === 'song' ? 'Set BPM' : 'Set duration'
      body = 'Swipe left or right, or drag the dial, to adjust the value. Select the circular checkmark to confirm and start playback. Options contains tap sync and advanced timing. BPM is a local clock, not automatic synchronization to external music.'
    }
  } else if (script && path.endsWith('/bpm')) {
    title = 'Tempo setup'
    body = 'Set a tempo, or tap four or more times to measure it. Confirm your tempo with the checkmark.'
  } else if (script && path.endsWith('/controls') && live.session?.scriptId === script.id) {
    title = 'Performance controls'
    body = 'Resume or restart the performance, change synchronization without losing your cue, or End session to stop and clear the received text. Studio cannot remotely erase an offline session.'
  } else if (script && path.endsWith('/perform') && live.session?.scriptId === script.id) {
    title = 'Reading controls'
    body = live.session.engine.getSnapshot().mode === 'manual'
      ? 'Swipe left for the previous cue or right for the next. Select the text to open performance controls. Help pauses playback; close Help, select the text and choose Resume to continue.'
      : 'Cues advance using the chosen timing. Select the text to pause and open performance controls. Help also pauses playback. Close Help, select the text and choose Resume to continue.'
  } else if (script) {
    title = 'Synchronization'
    body = script.textType === 'song'
      ? 'Swipe left or right to choose BPM or Manual, then select to confirm. BPM opens tempo setup. Manual opens the text immediately and lets you advance cues yourself.'
      : 'Swipe left or right to choose Manual or Time, then select to confirm. Manual opens the text immediately. Time opens the duration-per-cue dial.'
  } else if (path !== '/') {
    title = 'Unavailable text'
    body = 'This page has no active received text. Ended or reloaded sessions cannot be restored by Back. Select the Oculyr logo to receive a fresh Studio QR.'
  }

  function close() {
    restore.current = open
    setOpenFor(null)
  }

  useLayoutEffect(() => {
    if (!open && restore.current) {
      restore.current = false
      trigger.current?.getElement()?.focus({ preventScroll: true })
    }
  }, [open])

  return {
    trigger,
    open,
    toggle: () => {
      if (open) close()
      else { live.interruptReceive(); live.session?.engine.pause(); setOpenFor(location.key) }
    },
    overlay: <HelpPopup open={open} title={title} body={body} close={close} />,
  }
}
