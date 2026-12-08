import { useLayoutEffect, useRef, useState } from 'react'
import { TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { TapMode } from '@oculyr/sync'
import { MIN_CONFIRM_TAPS, TAP_INTERVAL_WINDOW } from '@oculyr/shared-types'
import { timingText } from './timing-values'

const regularReadout: readonly TextStyle[] = [TextStyle.NUMERAL1, TextStyle.NUMERAL2, TextStyle.BODY2_EMPHASIZED]
const mediumReadout: readonly TextStyle[] = [TextStyle.NUMERAL2, TextStyle.BODY2_EMPHASIZED]
const compactReadout: readonly TextStyle[] = [TextStyle.BODY2_EMPHASIZED]

export function TimingReadout({ mode, value, compact = false, size = 'large' }: {
  mode: TapMode; value: number | null; compact?: boolean; size?: 'large' | 'medium'
}) {
  if (value === null) return <TextView as="h2" textStyle={TextStyle.BODY2} textColor={TextColor.SECONDARY}>
    Waiting for taps
  </TextView>
  return <NumericReadout mode={mode} value={value} compact={compact} size={size} />
}

function NumericReadout({ mode, value, compact, size }: { mode: TapMode; value: number; compact: boolean; size: 'large' | 'medium' }) {
  const wholeMinutes = mode === 'time' && value >= 60_000 && value % 60_000 === 0
  const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3 })
    .format(mode === 'bpm' ? Math.round(value) : value / (wholeMinutes ? 60_000 : 1000))
  const label = timingText(value, mode)
  const viewport = useRef<HTMLDivElement>(null)
  const numeral = useRef<HTMLElement | null>(null)
  const styles = compact ? compactReadout : size === 'medium' ? mediumReadout : regularReadout
  const [fit, setFit] = useState({ label, compact, size, level: 0 })
  const level = fit.label === label && fit.compact === compact && fit.size === size ? fit.level : 0
  useLayoutEffect(() => {
    const outer = viewport.current
    const text = numeral.current
    if (!outer || !text) return
    let width = outer.clientWidth
    if (width > 0 && Math.max(text.scrollWidth, text.getBoundingClientRect().width) > width && level + 1 < styles.length) {
      setFit({ label, compact, size, level: level + 1 })
    }
    const observer = new ResizeObserver(() => {
      if (width === outer.clientWidth) return
      width = outer.clientWidth
      setFit({ label, compact, size, level: 0 })
    })
    observer.observe(outer)
    return () => observer.disconnect()
  }, [label, compact, size, level, styles])
  return <div ref={viewport} className="timing-value" data-testid="timing-readout">
    <TextView ref={(element: HTMLElement | null) => { numeral.current = element }} as="h2" aria-label={label}
      textStyle={styles[level]} textColor={TextColor.ACCENT} style={{ whiteSpace: 'nowrap' }}>
      {compact ? label : mode === 'bpm' ? number : `${number}${wholeMinutes ? 'min' : 's'}`}
    </TextView>
    {!compact && mode === 'bpm' && <TextView as="p" aria-hidden="true"
      textStyle={TextStyle.BODY2} textColor={TextColor.SECONDARY}>BPM</TextView>}
  </div>
}

export function TapFeedback({ count, stability }: { count: number; stability: string }) {
  return (
    <div className="tap-feedback">
      <div className="tap-history" aria-hidden="true" data-testid="tap-history">
        {Array.from({ length: TAP_INTERVAL_WINDOW }, (_, index) => <span key={index}
          className={index < Math.min(count, TAP_INTERVAL_WINDOW) ? 'tap-marker tap-marker-accepted' : 'tap-marker'}
          data-accepted={index < Math.min(count, TAP_INTERVAL_WINDOW)} />)}
      </div>
      <TextView as="p" textStyle={TextStyle.META1}>{count} {count === 1 ? 'tap' : 'taps'} measured</TextView>
      <TextView as="p" textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}
        data-testid="tap-stability">{count < MIN_CONFIRM_TAPS ? 'Measuring' : stability}</TextView>
    </div>
  )
}
