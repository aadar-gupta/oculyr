import { TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { TapMode } from '@oculyr/sync'
import { MIN_CONFIRM_TAPS, TAP_INTERVAL_WINDOW } from '@oculyr/shared-types'
import { timingText } from './timing-values'

export function TimingReadout({ mode, value, compact = false }: {
  mode: TapMode; value: number | null; compact?: boolean
}) {
  if (value === null) return (
    <TextView as="h2" textStyle={TextStyle.BODY2} textColor={TextColor.SECONDARY}>
      Waiting for taps
    </TextView>
  )
  const wholeMinutes = mode === 'time' && value >= 60_000 && value % 60_000 === 0
  const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3 })
    .format(mode === 'bpm' ? Math.round(value) : value / (wholeMinutes ? 60_000 : 1000))
  const label = timingText(value, mode)
  return (
    <div className="timing-value" data-testid="timing-readout">
      <TextView as="h2" aria-label={label} textStyle={compact ? TextStyle.BODY2_EMPHASIZED : TextStyle.NUMERAL1}
        textColor={TextColor.ACCENT}>
        {compact ? label : mode === 'bpm' ? number : `${number}${wholeMinutes ? 'min' : 's'}`}
      </TextView>
      {!compact && mode === 'bpm' && <TextView as="p" aria-hidden="true"
        textStyle={TextStyle.BODY2} textColor={TextColor.SECONDARY}>BPM</TextView>}
    </div>
  )
}

export function TapFeedback({ count, stability }: { count: number; stability: string }) {
  return (
    <div className="tap-feedback">
      <div className="tap-history" aria-hidden="true" data-testid="tap-history">
        {Array.from({ length: TAP_INTERVAL_WINDOW }, (_, index) => <span key={index}
          className={index < Math.min(count, TAP_INTERVAL_WINDOW) ? 'tap-marker tap-marker-accepted' : 'tap-marker'}
          data-accepted={index < Math.min(count, TAP_INTERVAL_WINDOW)} />)}
      </div>
      <TextView as="p" textStyle={TextStyle.BODY2}>{count} {count === 1 ? 'tap' : 'taps'} measured</TextView>
      <TextView as="p" textStyle={TextStyle.META2} textColor={TextColor.SECONDARY}
        data-testid="tap-stability">{count < MIN_CONFIRM_TAPS ? 'Measuring' : stability}</TextView>
    </div>
  )
}
