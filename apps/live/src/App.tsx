import { App } from '@wearables-ui-toolkit/mrbd'
import type { CSSProperties } from 'react'
import { useRef } from 'react'
import { BRAND } from '@oculyr/shared-types'
import {
  ReactRouterNavigationProvider, ReactRouterPageTransition,
} from '@wearables-ui-toolkit/mrbd/react-router'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { LiveProvider } from './LiveProvider'
import { SettingsPage } from './SettingsPage'
import { BpmPage } from './BpmPage'
import { TimingPage } from './TimingPage'
import { ReceivePage } from './ReceivePage'
import { PastePage } from './PastePage'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { PerformanceRoute } from './Performance'
import { BrandMark } from './BrandMark'
import { PerformanceControls } from './PerformanceControls'
import { HelpProvider } from './HelpProvider'
import './App.css'

const liveTheme = {
  '--uit-color-control-active': BRAND.palette.neuralMint,
  '--uit-color-text-accent': BRAND.palette.neuralMint,
  '--uit-color-icon-accent': BRAND.palette.neuralMint,
} as CSSProperties

function LiveApp() {
  const syncFocus = useRef<HTMLDivElement>(null)
  const restoreSyncFocus = () => syncFocus.current?.focus({ preventScroll: true })
  return (
    <BrowserRouter>
      <ReactRouterNavigationProvider>
        <App style={liveTheme}>
          <LiveProvider>
            <HelpProvider>
            <div className="live-frame">
              <BrandMark />
              <div className="live-route">
                <ReactRouterPageTransition initialFocus={{ selector: '[data-oculyr-primary]' }}
                  onTransitionEnd={restoreSyncFocus}>
                  {({ location }) => (
                    <Routes location={location}>
                      <Route path="/" element={<ReceivePage />} />
                      <Route path="/receive/paste" element={<PastePage />} />
                      <Route path="/settings" element={<SettingsPage />} />
                      <Route path="/scripts/:id" element={<SetupPage focusTarget={syncFocus} />} />
                      <Route path="/scripts/:id/bpm" element={<BpmPage />} />
                      <Route path="/scripts/:id/timing" element={<TimingPage />} />
                      <Route path="/scripts/:id/perform" element={<PerformanceRoute />} />
                      <Route path="/scripts/:id/controls" element={<PerformanceControls />} />
                      <Route path="*" element={<MissingPage />} />
                    </Routes>
                  )}
                </ReactRouterPageTransition>
              </div>
            </div>
            </HelpProvider>
          </LiveProvider>
        </App>
      </ReactRouterNavigationProvider>
    </BrowserRouter>
  )
}

export default LiveApp
