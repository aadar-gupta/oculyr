import { App } from '@wearables-ui-toolkit/mrbd'
import {
  ReactRouterNavigationProvider, ReactRouterPageTransition,
} from '@wearables-ui-toolkit/mrbd/react-router'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { LiveProvider } from './LiveProvider'
import { SettingsPage } from './SettingsPage'
import { StartPage } from './StartPage'
import { TimingPage } from './TimingPage'
import { LibraryPage } from './LibraryPage'
import { MissingPage } from './MissingPage'
import { SetupPage } from './SetupPage'
import { PerformanceRoute } from './Performance'
import { BrandMark } from './BrandMark'
import './App.css'

function LiveApp() {
  return (
    <BrowserRouter>
      <ReactRouterNavigationProvider>
        <App>
          <LiveProvider>
            <div className="live-frame">
              <BrandMark />
              <div className="live-route">
                <ReactRouterPageTransition initialFocus={{ selector: '[data-oculyr-primary]' }}>
                  {({ location }) => (
                    <Routes location={location}>
                      <Route path="/" element={<LibraryPage />} />
                      <Route path="/settings" element={<SettingsPage />} />
                      <Route path="/scripts/:id" element={<SetupPage />} />
                      <Route path="/scripts/:id/start" element={<StartPage />} />
                      <Route path="/scripts/:id/timing" element={<TimingPage />} />
                      <Route path="/scripts/:id/perform" element={<PerformanceRoute />} />
                      <Route path="*" element={<MissingPage />} />
                    </Routes>
                  )}
                </ReactRouterPageTransition>
              </div>
            </div>
          </LiveProvider>
        </App>
      </ReactRouterNavigationProvider>
    </BrowserRouter>
  )
}

export default LiveApp
