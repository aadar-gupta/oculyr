import { TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { TapMode } from '@oculyr/sync'
import { MIN_CONFIRM_TAPS, TAP_INTERVAL_WINDOW } from '@oculyr/shared-types'
import { timingText } from './timing-values'

import { compactReadout, mediumReadout, regularReadout, useReadoutFit } from './use-readout-fit'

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
  const { viewport, readoutRef, style } = useReadoutFit(label, compact ? compactReadout : size === 'medium' ? mediumReadout : regularReadout)
  return <div ref={viewport} className="timing-value" data-testid="timing-readout">
    <TextView ref={readoutRef} as="h2" aria-label={label}
      textStyle={style} textColor={TextColor.ACCENT} style={{ whiteSpace: 'nowrap' }}>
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
      <div className="tap-status">
        <TextView as="p" textStyle={TextStyle.META2}>{count} {count === 1 ? 'tap' : 'taps'} measured</TextView>
        <TextView as="p" textStyle={TextStyle.META2} textColor={TextColor.ACCENT}
          data-testid="tap-stability">{count < MIN_CONFIRM_TAPS ? 'Measuring' : stability}</TextView>
      </div>
    </div>
  )
}
