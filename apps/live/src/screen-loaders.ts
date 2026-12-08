export const loadSettings = () => import('./SettingsPage')
export const loadBpm = () => import('./BpmPage')
export const loadTiming = () => import('./TimingPage')
export const loadSetup = () => import('./SetupPage')
export const loadPerformance = () => import('./Performance')
export const loadPerformanceControls = () => import('./PerformanceControls')

/** Code only: never fetch or persist private session data. */
export async function prepareSessionScreens(): Promise<void> {
  await Promise.all([
    loadSettings(), loadBpm(), loadTiming(), loadSetup(), loadPerformance(), loadPerformanceControls(),
  ])
}
