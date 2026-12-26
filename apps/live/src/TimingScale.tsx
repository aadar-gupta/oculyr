import { STANDARD_BPM_VALUES, STANDARD_DURATION_VALUES_MS } from '@oculyr/shared-types'
import type { TapMode } from '@oculyr/sync'
import { dialPosition } from './timing-values'

export function TimingScale({ mode, value }: { mode: TapMode; value: number }) {
  const choices = mode === 'bpm' ? STANDARD_BPM_VALUES : STANDARD_DURATION_VALUES_MS
  const position = dialPosition(value, choices)
  return (
    <div className="timing-scale" aria-hidden="true" data-testid="timing-scale">
      {Array.from({ length: 21 }, (_, index) => {
        const offset = index - 10
        const stopIndex = offset < 0 ? Math.ceil(position) + offset : Math.floor(position) + offset
        const stop = choices[stopIndex]
        const current = offset === 0
        const major = stop !== undefined && (mode === 'bpm' ? stop % 5 === 0 : stopIndex % 5 === 0)
        return <span key={current ? 'indicator' : stopIndex}
          className={`timing-tick${current ? ' timing-tick-current' : major ? ' timing-tick-major' : ''}`}
          style={{ transform: `translateX(${offset * 100}%)`, visibility: !current && stop === undefined ? 'hidden' : 'visible' }}
          data-value={current ? value : stop} data-current={current} data-offset={offset} />
      })}
    </div>
  )
}
