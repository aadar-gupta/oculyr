import { App } from '@wearables-ui-toolkit/mrbd'
import type { CSSProperties, ReactNode } from 'react'
import { BRAND } from '@oculyr/shared-types'
import { lazy, Suspense, useLayoutEffect, useRef, useState } from 'react'
import {
  ReactRouterNavigationProvider, ReactRouterPageTransition,
} from '@wearables-ui-toolkit/mrbd/react-router'
import { BrowserRouter, Route, Routes, useParams } from 'react-router-dom'
import { LiveProvider } from './LiveProvider'
import { ReceivePage } from './ReceivePage'
import { LibraryPage } from './LibraryPage'
import { MissingPage } from './MissingPage'
import { BrandMark } from './BrandMark'
import { HelpProvider } from './HelpProvider'
import { ScreenBoundary, ScreenLoading } from './ScreenBoundary'
import { useLive } from './context'
import type { ReceiveRuntime } from './receive-runtime'
import {
  loadBpm, loadPerformance, loadPerformanceControls, loadSettings, loadSetup, loadTiming,
} from './screen-loaders'
import './App.css'

const SettingsPage = lazy(() => loadSettings().then(module => ({ default: module.SettingsPage })))
const BpmPage = lazy(() => loadBpm().then(module => ({ default: module.BpmPage })))
const TimingPage = lazy(() => loadTiming().then(module => ({ default: module.TimingPage })))
const SetupPage = lazy(() => loadSetup().then(module => ({ default: module.SetupPage })))
const PerformanceRoute = lazy(() => loadPerformance().then(module => ({ default: module.PerformanceRoute })))
const PerformanceControls = lazy(() => loadPerformanceControls().then(module => ({ default: module.PerformanceControls })))

function SessionScreen({ children }: { children: ReactNode }) {
  const { id } = useParams()
  const live = useLive()
  return live.scriptFor(id) ? children : <MissingPage />
}

function LiveApp({ runtime, onMounted }: { runtime: ReceiveRuntime; onMounted: () => void }) {
  const [dimForeground, setDimForeground] = useState(false)
  const [size, setSize] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  useLayoutEffect(() => {
    const update = () => {
      const width = window.innerWidth
      const height = window.innerHeight
      setSize(previous => previous.width === width && previous.height === height ? previous : { width, height })
    }
    const observer = new ResizeObserver(update)
    observer.observe(document.documentElement)
    window.addEventListener('resize', update)
    update()
    return () => { observer.disconnect(); window.removeEventListener('resize', update) }
  }, [])
  const displaySize = Math.min(600, size.width, size.height)
  const syncFocus = useRef<HTMLDivElement>(null)
  const restoreSyncFocus = () => syncFocus.current?.focus({ preventScroll: true })
  return (
    <BrowserRouter>
      <ReactRouterNavigationProvider>
        <div className="live-display" style={{
          '--live-brand-accent': BRAND.palette.neuralMint,
          '--live-display-width': `${displaySize}px`, '--live-display-height': `${displaySize}px`,
        } as CSSProperties}>
          <App style={{ inlineSize: '100%', blockSize: '100%' }}
            className={dimForeground ? 'live-app live-dim-foreground' : 'live-app'}>
            <LiveProvider runtime={runtime} onMounted={onMounted}>
              <HelpProvider>
                <div className="live-frame">
                  <BrandMark dimForeground={dimForeground} toggleVisibility={() => setDimForeground(previous => !previous)} />
                  <div className="live-route">
                    <ScreenBoundary>
                      <ReactRouterPageTransition initialFocus={{ selector: '[data-oculyr-primary]' }}
                        onTransitionEnd={restoreSyncFocus}>
                        {({ location }) => (
                          <Suspense fallback={<ScreenLoading />}>
                            <Routes location={location}>
                              <Route path="/" element={<LibraryPage />} />
                              <Route path="/folders/:folderId" element={<LibraryPage />} />
                              <Route path="/receive" element={<ReceivePage />} />
                              <Route path="/settings" element={<SettingsPage />} />
                              <Route path="/scripts/:id" element={<SessionScreen><SetupPage focusTarget={syncFocus} /></SessionScreen>} />
                              <Route path="/scripts/:id/bpm" element={<SessionScreen><BpmPage /></SessionScreen>} />
                              <Route path="/scripts/:id/timing" element={<SessionScreen><TimingPage /></SessionScreen>} />
                              <Route path="/scripts/:id/perform" element={<SessionScreen><PerformanceRoute /></SessionScreen>} />
                              <Route path="/scripts/:id/controls" element={<SessionScreen><PerformanceControls /></SessionScreen>} />
                              <Route path="*" element={<MissingPage />} />
                            </Routes>
                          </Suspense>
                        )}
                      </ReactRouterPageTransition>
                    </ScreenBoundary>
                  </div>
                </div>
              </HelpProvider>
            </LiveProvider>
          </App>
        </div>
      </ReactRouterNavigationProvider>
    </BrowserRouter>
  )
}

export default LiveApp
