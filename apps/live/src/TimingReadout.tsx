import { TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { TapMode } from '@oculyr/sync'
import { MIN_CONFIRM_TAPS } from '@oculyr/shared-types'
import { timingText } from './timing-values'

import { compactReadout, mediumReadout, regularReadout, useReadoutFit } from './use-readout-fit'

export function TimingReadout({ mode, value, compact = false, size = 'large' }: {
  mode: TapMode; value: number | null; compact?: boolean; size?: 'large' | 'medium'
}) {
  if (value === null) return null
  return <NumericReadout mode={mode} value={value} compact={compact} size={size} />
}

function NumericReadout({ mode, value, compact, size }: { mode: TapMode; value: number; compact: boolean; size: 'large' | 'medium' }) {
  const wholeMinutes = mode === 'time' && value >= 60_000 && value % 60_000 === 0
  const number = new Intl.NumberFormat('en', { maximumFractionDigits: 3 })
    .format(mode === 'bpm' ? Math.round(value) : value / (wholeMinutes ? 60_000 : 1000))
  const label = timingText(value, mode)
  const duration = size === 'large' ? number.padStart(2, '0') : number + (wholeMinutes ? 'min' : 's')
  const readout = mode === 'bpm' ? number : duration
  const { viewport, readoutRef, style } = useReadoutFit(label, compact ? compactReadout : size === 'medium' ? mediumReadout : regularReadout)
  return <div ref={viewport} className="timing-value" data-testid="timing-readout">
    <TextView ref={readoutRef} as="h2" aria-label={label}
      textStyle={style} textColor={TextColor.ACCENT} style={{ whiteSpace: 'nowrap' }}>
      {compact ? label : readout}
    </TextView>
    {!compact && (mode === 'bpm' || size === 'large') && <TextView as="p" aria-hidden="true"
      textStyle={TextStyle.BODY2} textColor={TextColor.SECONDARY}>{mode === 'bpm' ? 'BPM' : wholeMinutes ? 'min per cue' : 'sec per cue'}</TextView>}
  </div>
}

export function TapFeedback({ count, uneven }: { count: number; uneven: boolean }) {
  return (
    <div className="tap-feedback">
      <div className="tap-history" aria-hidden="true" data-testid="tap-history">
        {Array.from({ length: MIN_CONFIRM_TAPS }, (_, index) => <span key={index}
          className={index < Math.min(count, MIN_CONFIRM_TAPS) ? 'tap-marker tap-marker-accepted' : 'tap-marker'}
          data-accepted={index < Math.min(count, MIN_CONFIRM_TAPS)} />)}
      </div>
      {uneven && <TextView as="p" textStyle={TextStyle.META2} role="status">Uneven rhythm</TextView>}
    </div>
  )
}
