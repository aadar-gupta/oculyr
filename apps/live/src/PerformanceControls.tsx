import { usePageHeaderMeasurement } from './page-layout'
import { useCallback, useMemo, useState } from 'react'
import { createLiveMaterial, useLiveShape } from './live-material'
import { ListItem,  VerticalList } from '@wearables-ui-toolkit/mrbd'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useSyncExternalStore } from 'react'
import type { Script } from '@oculyr/shared-types'
import type { PlaybackEngine } from '@oculyr/sync'
import { useLive } from './context'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { LivePage } from './live-theme'
import { modesForContent } from './content-policy'
import { StepNavigation } from './StepNavigation'

export function PerformanceControls() {
  const { id } = useParams()
  const live = useLive()
  const script = live.scriptFor(id)
  if (!script) return <MissingPage />
  if (!live.session || live.session.scriptId !== id) {
    if (live.activePath !== `/scripts/${script.id}/controls`) return null
    return <SetupPage />
  }
  return <Controls script={script} engine={live.session.engine} />
}

function Controls({ script, engine }: { script: Script; engine: PlaybackEngine }) {
  const { pageRef, headerHeight } = usePageHeaderMeasurement()
  const materials = useMemo(() => Array.from({ length: 4 }, () => createLiveMaterial()), [])
  const shape = useLiveShape()
  const navigate = useNavigate()
  const location = useLocation()
  const live = useLive()
  const state = useSyncExternalStore(engine.subscribe.bind(engine), engine.getSnapshot.bind(engine))
  const focusPrimary = useCallback((element: HTMLDivElement | null) => {
    if (live.activePath === `/scripts/${script.id}/controls`) element?.focus({ preventScroll: true })
  }, [live.activePath, script.id])
  const [page, setPage] = useState(0)
  const ended = state.status === 'ended'
  function closeControls() {
    if (location.state?.controlsPushed) navigate(-1)
    else navigate(`/scripts/${script.id}/perform`, { replace: true })
  }
  function restart() {
    engine.restart()
    engine.start()
    closeControls()
  }
  function adjust(path: string) {
    navigate(path, { replace: true, state: { returnToPerformance: Boolean(location.state?.controlsPushed) } })
  }
  return (
    <LivePage ref={pageRef} showHeader={false} headerText="Performance controls" headerMetadata={script.title} enableSystemBarInset={false}>
      <div className="live-action-shell">
      <VerticalList insetForHeader headerHeight={headerHeight} ariaLabel="Performance controls">
        {page === 0 ? <>
        <ListItem ref={focusPrimary} material={materials[0]} shapeProvider={shape} data-oculyr-primary="" title={ended ? 'Restart ' : 'Resume '}
          subtitle={ended ? 'Finished' : `Cue ${state.cueIndex + 1} of ${state.cueCount}`} onClick={() => {
          if (ended) restart()
          else { engine.resume(); closeControls() }
        }} />
        <ListItem material={materials[3]} shapeProvider={shape} title="End session" onClick={live.endSession} />
        </> : <>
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
        </>}
      </VerticalList>
      <div className="live-action-dock"><StepNavigation index={page} count={2} label="Performance actions" change={setPage} /></div>
      </div>
    </LivePage>
  )
}

