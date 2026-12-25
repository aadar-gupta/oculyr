import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import type { RefObject } from 'react'
import { useLocation } from 'react-router-dom'
import { HelpContext } from './help-context'
import { useLive } from './context'
import { HelpPopup } from './HelpPopup'

export function useScreenHelp(returnTo?: RefObject<ButtonHandle | null>) {
  const live = useLive()
  const location = useLocation()
  const { timing } = useContext(HelpContext)
  const [openFor, setOpenFor] = useState<string | null>(null)
  const defaultTrigger = useRef<ButtonHandle>(null)
  const trigger = returnTo ?? defaultTrigger
  const restore = useRef(false)
  const open = openFor === location.key
  const path = location.pathname
  const script = live.scriptFor(path.split('/')[2])
  const stage = timing.path === path ? timing.stage : location.search.includes('input=tap') ? 'tap' : 'dial'
  let title = live.receive.script ? 'Current session' : 'Session code'
  let body = live.receive.script
    ? 'Choose synchronization for this received text. Exit or Home ends the session and clears its text and adjustments. Reloading or closing also loses the session.'
    : 'Start a session here. On the text’s Studio page, enter this code and choose Save and send. Share the code only with your intended sender. Codes expire in ten minutes. Exit ends the session; interrupted delivery needs a fresh session.'
  if (path === '/' || path.startsWith('/folders/')) {
    title = 'Account library'
    body = 'Choose Connect glasses, then enter its code in Studio and approve read-only access to all saved files and folders. This browser remembers the connection, so later visits need no new code. Unsaved drafts stay in Studio. Home or End session clears the performance, not the account connection. Disconnect here or revoke in Studio to stop future reads; downloaded offline text cannot be recalled.'
  }
  if (path === '/privacy' || path === '/terms') {
    title = path === '/privacy' ? 'Privacy Policy' : 'Terms of Service'
    body = 'Scroll down to read the document. Use Back to return to the previous screen.'
  } else if (path === '/settings') {
    title = 'Display settings'
    body = 'Choose how your cues appear: arrangement, size, alignment, colour and indicators. Changes last for this session and do not change your saved tracks.'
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
      body = 'Swipe left or right to adjust the value. Browser pointer dragging is also available on the dial. Select the circular checkmark to confirm and start playback. Options contains tap sync and advanced timing. BPM is a local clock, not automatic synchronization to external music.'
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
  } else if (path !== '/' && path !== '/receive' && !path.startsWith('/folders/')) {
    title = 'Unavailable text'
    body = 'This page has no active received text. Ended or reloaded sessions cannot be restored by Back. Select the Oculyr logo to start a fresh session.'
  }
  body += ' Sun/moon: choose Light surroundings for brighter text, or Dark surroundings for softer text. This changes app contrast, not glasses brightness. Black stays optically clear; a bright real-world scene can still wash out text.'
  body += ' Neural Band: swipe thumb along index finger to navigate, tap index to thumb to select, and tap middle to thumb for system Back.'

  function close() {
    restore.current = open
    setOpenFor(null)
    if (path === '/' || path === '/receive' || path.startsWith('/folders/')) live.resumeReceive()
  }

  useLayoutEffect(() => {
    if (!open && restore.current) {
      restore.current = false
      trigger.current?.getElement()?.focus({ preventScroll: true })
    }
  }, [open, trigger])

  return {
    trigger,
    open,
    toggle: () => {
      if (open) close()
      else { live.interruptReceive(); live.session?.engine.pause(); setOpenFor(location.key) }
    },
    overlay: <HelpPopup key={openFor ?? 'closed'} open={open} title={title} body={body} close={close} />,
  }
}
