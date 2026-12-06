import { defineConfig } from '@playwright/test'
import process from 'node:process'
import { resolvePlaywrightWorkers } from './test-workers.js'

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: resolvePlaywrightWorkers(process.env.PLAYWRIGHT_WORKERS, Boolean(process.env.CI)),
  timeout: 20_000,
  outputDir: '../../test-results/live',
  reporter: [
    ['list'],
    ['junit', { outputFile: '../../test-results/live-browser.xml' }],
    ['html', { outputFolder: '../../playwright-report/live', open: 'never' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4174',
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'display-600', use: { viewport: { width: 600, height: 600 } } },
    { name: 'desktop', use: { viewport: { width: 1000, height: 800 } } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4174 --strictPort',
    url: 'http://127.0.0.1:4174',
    reuseExistingServer: false,
    timeout: 15_000,
  },
})
