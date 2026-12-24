import { useCallback, useEffect, useRef } from 'react'
import { InteractableBase, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { TapMode } from '@oculyr/sync'
import { MAX_BPM, MAX_DURATION_MS, MIN_BPM, MIN_DURATION_MS, STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS } from '@oculyr/shared-types'
import { TimingScale } from './TimingScale'
import { TimingDrag } from './timing-drag'
import { adjustTiming, dialPosition, timingText } from './timing-values'

export function TimingDial({ mode, value, active, change, confirm }: {
  mode: TapMode
  value: number
  active: boolean
  change: (value: number) => void
  confirm: () => void
}) {
  const surface = useRef<HTMLDivElement>(null)
  const drag = useRef(new TimingDrag())
  const latestValue = useRef(value)
  const choices = mode === 'bpm' ? STANDARD_BPM_VALUES : STANDARD_DURATION_VALUES_MS
  const position = dialPosition(value, choices)
  const focusControl = useCallback((control: HTMLDivElement | null) => {
    if (active) control?.focus({ preventScroll: true })
  }, [active])

  function finish(cancel: boolean) {
    const id = drag.current.pointerId
    if (cancel) drag.current.cancel()
    else if (id !== null) drag.current.end(id)
    const element = surface.current
    if (id !== null && element?.hasPointerCapture(id)) element.releasePointerCapture(id)
  }

  useEffect(() => {
    const tracker = drag.current
    const element = surface.current
    function cancel() {
      const id = tracker.pointerId
      tracker.cancel()
      if (id !== null && element?.hasPointerCapture(id)) element.releasePointerCapture(id)
    }
    function hidden() { if (document.hidden) cancel() }
    function keyboard() {
      cancel()
      tracker.allowKeyboardActivation()
    }
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !element?.contains(event.target)) cancel()
    }
    function released(event: PointerEvent) {
      if (tracker.pointerId !== event.pointerId) return
      if (event.type === 'pointercancel') cancel()
      else {
        tracker.end(event.pointerId)
        if (element?.hasPointerCapture(event.pointerId)) element.releasePointerCapture(event.pointerId)
      }
    }
    if (!active) cancel()
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('pointerup', released)
    window.addEventListener('pointercancel', released)
    window.addEventListener('keydown', keyboard, true)
    window.addEventListener('pointerdown', outside, true)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('pointerup', released)
      window.removeEventListener('pointercancel', released)
      window.removeEventListener('keydown', keyboard, true)
      window.removeEventListener('pointerdown', outside, true)
      cancel()
    }
  }, [active])

  return (
    <div ref={surface} className="timing-pointer-surface" data-testid="timing-drag-surface"
      onPointerDownCapture={event => {
        if (!active || document.hidden || !event.isPrimary || event.button !== 0) return
        drag.current.begin(event.pointerId, event.clientX, event.clientY,
          event.currentTarget.getBoundingClientRect().width, latestValue.current, mode)
      }}
      onKeyDownCapture={event => {
        if (!active || document.hidden || (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft')) return
        event.preventDefault()
        event.stopPropagation()
        const selected = adjustTiming(latestValue.current, mode, event.key === 'ArrowRight' ? 1 : -1)
        latestValue.current = selected
        change(selected)
      }}
      onPointerMoveCapture={event => {
        if (!active || document.hidden || drag.current.pointerId !== event.pointerId) return
        event.stopPropagation()
        const next = drag.current.move(event.pointerId, event.clientX, event.clientY)
        if (next.recognized) {
          event.preventDefault()
          if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId)
          if (next.value !== null && next.value !== latestValue.current) {
            latestValue.current = next.value
            change(next.value)
          }
        }
      }}
      onPointerUpCapture={event => {
        if (drag.current.pointerId === event.pointerId) finish(false)
      }}
      onPointerCancelCapture={event => {
        if (drag.current.pointerId === event.pointerId) finish(true)
      }}
      onLostPointerCapture={event => {
        if (event.target === event.currentTarget && drag.current.pointerId === event.pointerId) finish(true)
      }}
      onClickCapture={event => {
        if (!active || document.hidden || drag.current.consumeActivation()) {
          event.preventDefault()
          event.stopPropagation()
        }
      }}>
      <InteractableBase as="div" ref={focusControl} className="timing-dial" data-oculyr-primary="" tabIndex={0}
        role="slider" aria-valuemin={0} aria-valuemax={choices.length - 1} aria-valuenow={position}
        aria-label={mode === 'bpm' ? 'BPM dial' : 'Duration dial'} aria-valuetext={timingText(value, mode)}
        onActivate={() => { if (active && !document.hidden) confirm() }}>
        <div className="timing-ruler">
          <TimingScale mode={mode} value={value} />
          <div className="timing-endpoints" aria-hidden="true">
            <TextView textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>
              {mode === 'bpm' ? `${MIN_BPM} BPM` : `${MIN_DURATION_MS / 1000} SEC`}
            </TextView>
            <TextView textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}>
              {mode === 'bpm' ? `${MAX_BPM} BPM` : `${MAX_DURATION_MS / 60_000} MIN`}
            </TextView>
          </div>
        </div>
      </InteractableBase>
    </div>
  )
}
