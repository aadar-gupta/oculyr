import { defineConfig } from '@playwright/test'
import process from 'node:process'

const override = process.env.PLAYWRIGHT_WORKERS?.trim()
const workers = override === undefined ? process.env.CI ? 2 : 4 : Number(override)
if ((override !== undefined && !/^\d+$/.test(override)) || !Number.isSafeInteger(workers) || workers < 1) {
  throw new Error('PLAYWRIGHT_WORKERS must be a positive safe integer')
}

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  workers,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 25_000,
  outputDir: '../../test-results/studio',
  reporter: [
    ['list'],
    ['junit', { outputFile: '../../test-results/studio-browser.xml' }],
    ['html', { outputFolder: '../../playwright-report/studio', open: 'never' }],
  ],
  use: {
    baseURL: 'http://127.0.0.1:4175',
    browserName: 'chromium',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: 'npm run preview -- --host 127.0.0.1 --port 4175 --strictPort',
    url: 'http://127.0.0.1:4175',
    reuseExistingServer: false,
    timeout: 15_000,
  },
})
