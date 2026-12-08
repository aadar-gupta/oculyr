import { App, TextColor, TextStyle, TextView } from '@wearables-ui-toolkit/mrbd'
import type { CSSProperties } from 'react'
import { useLayoutEffect, useRef, useState } from 'react'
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
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { PerformanceRoute } from './Performance'
import { BrandMark } from './BrandMark'
import { PerformanceControls } from './PerformanceControls'
import { HelpProvider } from './HelpProvider'
import { LivePage } from './live-theme'
import './App.css'

const liveTheme = {
  inlineSize: '100%',
  blockSize: '100%',
  '--uit-color-control-active': BRAND.palette.neuralMint,
  '--uit-color-text-accent': BRAND.palette.neuralMint,
  '--uit-color-icon-accent': BRAND.palette.neuralMint,
} as CSSProperties

function LiveApp() {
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
  const supportedDisplay = size.width === 600 && size.height === 600
  const syncFocus = useRef<HTMLDivElement>(null)
  const restoreSyncFocus = () => syncFocus.current?.focus({ preventScroll: true })
  return (
    <BrowserRouter>
      <ReactRouterNavigationProvider>
        <App style={{ ...liveTheme, '--live-display-width': `${size.width}px`, '--live-display-height': `${size.height}px` } as CSSProperties}>
          {supportedDisplay ? <LiveProvider>
            <HelpProvider>
            <div className="live-frame">
              <BrandMark />
              <div className="live-route">
                <ReactRouterPageTransition initialFocus={{ selector: '[data-oculyr-primary]' }}
                  onTransitionEnd={restoreSyncFocus}>
                  {({ location }) => (
                    <Routes location={location}>
                      <Route path="/" element={<ReceivePage />} />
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
          </LiveProvider> : <LivePage headerText="Meta display required" enableSystemBarInset={false}>
            <div className="live-copy compact-message display-required" role="status">
              <TextView as="h1" textStyle={TextStyle.BODY2_EMPHASIZED}>Meta display required</TextView>
              <TextView as="p" textStyle={TextStyle.META1} textColor={TextColor.SECONDARY}>
                Open Oculyr Live on a 600 × 600 Meta display.
              </TextView>
            </div>
          </LivePage>}
        </App>
      </ReactRouterNavigationProvider>
    </BrowserRouter>
  )
}

export default LiveApp
