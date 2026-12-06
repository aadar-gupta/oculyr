import { usePageHeaderMeasurement } from './page-layout'
import { useMemo } from 'react'
import { createLiveMaterial, useLiveShape } from './live-material'
import { ListItem,  VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useNavigate, useParams } from 'react-router-dom'
import { useSyncExternalStore } from 'react'
import type { Script } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'
import { useLive } from './context'
import { findSample } from './samples'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { LivePage } from './live-theme'

export function PerformanceControls() {
  const { id } = useParams()
  const live = useLive()
  const script = findSample(id)
  if (!script) return <MissingPage />
  if (!live.session || live.session.scriptId !== id) return <SetupPage />
  return <Controls script={script} engine={live.session.engine} />
}

function Controls({ script, engine }: { script: Script; engine: PlaybackEngine }) {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useMemo(() => Array.from({ length: 6 }, () => createLiveMaterial()), [])
  const shape = useLiveShape()
  const navigate = useNavigate()
  const live = useLive()
  const state = useSyncExternalStore(engine.subscribe.bind(engine), engine.getSnapshot.bind(engine))
  const ended = state.status === 'ended'
  function restart() {
    engine.restart()
    engine.start()
    navigate(-1)
  }
  function adjust(path: string) {
    navigate(path, { replace: true, state: { returnToPerformance: true } })
  }
  return (
    <LivePage ref={pageRef} showHeader={false} headerText="Performance controls" headerMetadata={script.title} enableSystemBarInset={false}>
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Performance controls">
        <ListItem material={materials[0]} shapeProvider={shape} data-oculyr-primary="" title={ended ? 'Restart ' : 'Resume '}
          subtitle={ended ? 'Finished' : `Cue ${state.cueIndex + 1} of ${state.cueCount}`} onClick={() => {
          if (ended) restart()
          else { engine.resume(); navigate(-1) }
        }} />
        {state.mode !== 'manual' && <ListItem material={materials[1]} shapeProvider={shape} title={state.mode === 'bpm' ? 'Adjust tempo ' : 'Adjust duration '}
          subtitle={state.mode === 'bpm' ? `${state.presets.bpm.bpm} BPM` : `${state.presets.time.durationMs / 1000} seconds`}
          onClick={() => adjust(`/scripts/${script.id}/timing`)} />}
        <ListItem material={materials[2]} shapeProvider={shape} title="Switch sync mode" onClick={() => adjust(`/scripts/${script.id}`)} />
        <ListItem material={materials[3]} shapeProvider={shape} title="Display settings" onClick={() => navigate('/settings', { replace: true })} />
        {!ended && <ListItem material={materials[4]} shapeProvider={shape} title="Restart" onClick={restart} />}
        <ListItem material={materials[5]} shapeProvider={shape} title="End performance" onClick={() => {
          live.exit()
          navigate('/', { replace: true })
        }} />
      </VerticalList>
    </LivePage>
  )
}

