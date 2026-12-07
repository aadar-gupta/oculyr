import { defineConfig } from '@playwright/test'
import process from 'node:process'

if (process.env.VITE_SUPABASE_URL !== 'http://127.0.0.1:55321'
  || !process.env.OCULYR_LIVE_SESSION_SERVICE_KEY
  || process.env.OCULYR_LIVE_SESSION_ARTIFACT_GUARD !== '1'
  || !process.env.NODE_OPTIONS?.includes('secret-redaction.mjs')) {
  throw new Error('Run the isolated local Live session wrapper.')
}
export default defineConfig({
  testDir: './e2e-session', fullyParallel: false, workers: 1,
  timeout: 90_000, retries: 0, forbidOnly: true,
  outputDir: '../../test-results/live-session', preserveOutput: 'never',
  reporter: [['../../scripts/secret-redaction.mjs', { suite: 'live-session' }]],
  use: {
    baseURL: 'http://127.0.0.1:4177', browserName: 'chromium',
    viewport: { width: 600, height: 600 },
    trace: 'off', screenshot: 'off', video: 'off',
  },
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4177 --strictPort',
    cwd: import.meta.dirname,
    url: 'http://127.0.0.1:4177', reuseExistingServer: false, timeout: 15_000,
    // Service key must not enter Vite, including its preview process.
    env: { OCULYR_LIVE_SESSION_SERVICE_KEY: '', NODE_OPTIONS: '', OCULYR_LIVE_SESSION_ARTIFACT_GUARD: '' },
    stdout: 'ignore', stderr: 'ignore',
  },
})
