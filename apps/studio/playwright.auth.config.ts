import { defineConfig } from '@playwright/test'
import process from 'node:process'

const studioOnly = process.env.OCULYR_STUDIO_ONLY === 'true'
const override = process.env.PLAYWRIGHT_WORKERS?.trim()
const workers = override === undefined ? 2 : Number(override)
if ((override !== undefined && !/^\d+$/.test(override)) || !Number.isSafeInteger(workers) || workers < 1) throw new Error('PLAYWRIGHT_WORKERS must be a positive safe integer')
if (process.env.VITE_SUPABASE_URL !== 'http://127.0.0.1:55321' || !process.env.OCULYR_TEST_PASSWORD
  || process.env.OCULYR_AUTH_ARTIFACT_GUARD !== '1') throw new Error('Run the isolated local Auth test wrapper.')
export default defineConfig({
  ...(studioOnly ? { grepInvert: /@cross-app/ } : {}),
  testDir: './e2e-auth', fullyParallel: true, workers, timeout: 60_000, forbidOnly: Boolean(process.env.CI),
  retries: 0, outputDir: '../../test-results/studio-auth', preserveOutput: 'never',
  // Never use list/HTML/built-in JUnit: even escaped or compressed failure
  // diagnostics can include a bearer QR or the complete private snapshot.
  reporter: [['../../scripts/secret-redaction.mjs']],
  use: { baseURL: 'http://127.0.0.1:4176', browserName: 'chromium', trace: 'off', screenshot: 'off', video: 'off' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: [
    { command: 'npm run preview -- --outDir dist-auth --host 127.0.0.1 --port 4176 --strictPort',
      url: 'http://127.0.0.1:4176', reuseExistingServer: false, timeout: 15_000 },
    ...(studioOnly ? [] : [{ command: 'npm run preview --workspace live -- --host 127.0.0.1 --port 4177 --strictPort',
      url: 'http://127.0.0.1:4177', reuseExistingServer: false, timeout: 15_000 }]),
  ],
})
