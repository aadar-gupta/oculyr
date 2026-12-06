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
import { modesForContent } from './content-policy'

export function PerformanceControls() {
  const { id } = useParams()
  const live = useLive()
  const script = findSample(id)
  if (!script) return <MissingPage />
  if (!live.session || live.session.scriptId !== id) {
    if (live.activePath !== `/scripts/${script.id}/controls`) return null
    return <SetupPage />
  }
  return <Controls script={script} engine={live.session.engine} />
}

function Controls({ script, engine }: { script: Script; engine: PlaybackEngine }) {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useMemo(() => Array.from({ length: 5 }, () => createLiveMaterial()), [])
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
        {state.mode !== 'manual' && <ListItem material={materials[1]} shapeProvider={shape} title={state.mode === 'bpm' ? 'Adjust BPM ' : 'Adjust time '}
          subtitle={state.mode === 'bpm' ? `${state.presets.bpm.bpm} BPM` : `${state.presets.time.durationMs / 1000} seconds`}
          onClick={() => adjust(`/scripts/${script.id}/timing`)} />}
        {modesForContent(script).filter(mode => mode !== state.mode).map(mode =>
          <ListItem key={mode} material={materials[2]} shapeProvider={shape}
            title={`Use ${mode === 'bpm' ? 'BPM' : mode === 'time' ? 'Time' : 'Manual'}`}
            onClick={() => {
              live.setMode(script.id, mode)
              adjust(`/scripts/${script.id}`)
            }} />)}
        <ListItem material={materials[3]} shapeProvider={shape} title="Select new text" onClick={() => {
          live.exit()
          navigate('/', { replace: true })
        }} />
        <ListItem material={materials[4]} shapeProvider={shape} title="Exit" onClick={() => {
          live.exit()
          navigate('/', { replace: true })
        }} />
      </VerticalList>
    </LivePage>
  )
}

