import { useContext, useLayoutEffect, useRef, useState } from 'react'
import type { ButtonHandle } from '@wearables-ui-toolkit/mrbd'
import { useLocation } from 'react-router-dom'
import { HelpContext } from './help-context'
import { useLive } from './context'
import { HelpPopup } from './HelpPopup'
import { findSample } from './samples'

export function useScreenHelp() {
  const live = useLive()
  const location = useLocation()
  const { timing } = useContext(HelpContext)
  const [openFor, setOpenFor] = useState<string | null>(null)
  const trigger = useRef<ButtonHandle>(null)
  const restore = useRef(false)
  const open = openFor === location.key
  const path = location.pathname
  const script = findSample(path.split('/')[2])
  const stage = timing.path === path ? timing.stage : location.search.includes('input=tap') ? 'tap' : 'dial'
  let title = 'Track library'
  let body = 'Swipe up or down to choose a track, then select to open it. Neighboring cards preview the previous and next tracks. The fraction shows your position. The Oculyr logo returns Home.'
  if (path === '/settings') {
    title = 'Display settings'
    body = 'Choose how your cues appear: arrangement, size, alignment, colour and indicators. Changes last for this session and do not change your saved tracks.'
  } else if (script && path.endsWith('/timing')) {
    if (stage === 'advanced') {
      title = 'Timing options'
      body = 'Enter exact BPM or seconds. BPM rounds to a whole number; beats per cue may be fractional. Start offset skips into the text; zero starts at the beginning. Count-in is optional. Apply options keeps changes for this performance; Save default also saves the local preset.'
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
    body = 'Resume your performance, choose another text or finish. Change synchronization or adjust the active BPM or cue duration without losing your place.'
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
    title = 'Unavailable track'
    body = 'This track or page is unavailable. Select the Oculyr logo to return to the local track library.'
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
      else { live.session?.engine.pause(); setOpenFor(location.key) }
    },
    overlay: <HelpPopup open={open} title={title} body={body} close={close} />,
  }
}
