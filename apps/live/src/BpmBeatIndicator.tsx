import { useCallback, useSyncExternalStore } from 'react'
import { PaginationIndicator, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { PlaybackEngine } from '@oculyr/sync'
import { beatGroup, bpmBeat } from './bpm-beat'

export function BpmBeatIndicator({ engine }: { engine: PlaybackEngine }) {
  const subscribe = useCallback((notify: () => void) => engine.subscribe(notify), [engine])
  const getBeat = useCallback(() => bpmBeat(engine.getSnapshot()), [engine])
  const beat = useSyncExternalStore(subscribe, getBeat)
  const count = beatGroup(engine.getSnapshot().presets)
  if (beat === null) return null
  return <div className="performance-beats" role="img" aria-label={`Beat ${beat} of ${count}`} data-testid="bpm-beat-indicator">
    <div aria-hidden="true">{count > 8 || count === 1 ? <TextView textStyle={TextStyle.META2}>{beat} / {count}</TextView>
      : <PaginationIndicator mode="dots" pageCount={count} currentPage={beat - 1} />}</div>
  </div>
}
