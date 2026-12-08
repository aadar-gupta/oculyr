import { useCallback, useEffect, useRef } from 'react'
import { IsolatedControl } from '@wearables-ui-toolkit/mrbd'
import type { TapMode } from '@oculyr/sync'
import { STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS } from '@oculyr/shared-types'
import { useLiveMaterial, useLiveShape } from './live-material'
import { TimingDrag } from './timing-drag'
import { adjustTiming, dialPosition, timingText } from './timing-values'

export function TimingDial({ mode, value, active, change, confirm }: {
  mode: TapMode
  value: number
  active: boolean
  change: (value: number) => void
  confirm: () => void
}) {
  const material = useLiveMaterial()
  const shape = useLiveShape()
  const surface = useRef<HTMLDivElement>(null)
  const drag = useRef(new TimingDrag())
  const latestValue = useRef(value)
  const releasedDirection = useRef<-1 | 1 | null>(null)
  const choices = mode === 'bpm' ? STANDARD_BPM_VALUES : STANDARD_DURATION_VALUES_MS
  const position = dialPosition(value, choices)
  const focusControl = useCallback((control: { getElement(): HTMLElement | null } | null) => {
    if (active) control?.getElement()?.focus({ preventScroll: true })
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
    <div ref={surface} data-testid="timing-drag-surface"
      onPointerDownCapture={event => {
        if (!active || document.hidden || !event.isPrimary || event.button !== 0) return
        drag.current.begin(event.pointerId, event.clientX, event.clientY,
          event.currentTarget.getBoundingClientRect().width, latestValue.current, mode)
      }}
      onKeyDownCapture={event => {
        releasedDirection.current = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : null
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
      <IsolatedControl ref={focusControl} data-oculyr-primary="" material={material} shapeProvider={shape} width="100%"
        value={position} minimumValue={0} maximumValue={choices.length - 1}
        incrementPercentage={1 / (choices.length - 1)} animated={false}
        role="slider"
        aria-label={mode === 'bpm' ? 'BPM dial' : 'Duration dial'} aria-valuetext={timingText(value, mode)}
        onValueChanged={next => {
          const direction = releasedDirection.current ?? (next === position ? null : next > position ? 1 : -1)
          releasedDirection.current = null
          if (active && direction !== null) {
            const selected = adjustTiming(latestValue.current, mode, direction)
            latestValue.current = selected
            change(selected)
          }
        }}
        onClick={() => { if (active && !document.hidden) confirm() }} />
    </div>
  )
}
