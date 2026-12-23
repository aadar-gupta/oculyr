import { useCallback, useSyncExternalStore } from 'react'
import { PaginationIndicator } from '@wearables-ui-toolkit/mrbd'
import type { PlaybackEngine } from '@oculyr/sync'
import { BPM_BEAT_CYCLE, bpmBeat } from './bpm-beat'

export function BpmBeatIndicator({ engine }: { engine: PlaybackEngine }) {
  const subscribe = useCallback((notify: () => void) => engine.subscribe(notify), [engine])
  const getBeat = useCallback(() => bpmBeat(engine.getSnapshot()), [engine])
  const beat = useSyncExternalStore(subscribe, getBeat)
  if (beat === null) return null
  return <div className="performance-beats" role="img" aria-label={`Beat ${beat} of ${BPM_BEAT_CYCLE}`} data-testid="bpm-beat-indicator">
    <div aria-hidden="true"><PaginationIndicator mode="dots" pageCount={BPM_BEAT_CYCLE} currentPage={beat - 1} /></div>
  </div>
}
