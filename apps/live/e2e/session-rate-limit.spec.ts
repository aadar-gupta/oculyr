import { expect, noOverflow, test } from './fixtures.js'

test.use({ expectedSessionRateLimit: true })

for (const format of ['seconds', 'http-date', 'malformed', 'missing'] as const) {
  test(`session creation shows rate limits and honors ${format} Retry-After without automatic replay`, async ({ page }) => {
    const now = new Date('2026-12-08T06:00:00Z')
    await page.clock.install({ time: now })
    await page.clock.pauseAt(new Date(now.getTime() + 1000))
    const seconds = format === 'seconds' || format === 'http-date' ? 60 : 2
    const deadline = now.getTime() + 1000 + seconds * 1000
    let starts = 0
    await page.route('http://127.0.0.1:55321/functions/v1/connect/handoffs', async route => {
      if (route.request().method() !== 'POST') { await route.fallback(); return }
      starts++
      if (starts > 1) { await route.fallback(); return }
      const headers: Record<string, string> = {
        'access-control-allow-origin': 'http://127.0.0.1:4174',
        'access-control-expose-headers': 'Retry-After',
      }
      if (format !== 'missing') headers['retry-after'] = format === 'seconds' ? '60'
        : format === 'http-date' ? new Date(deadline).toUTCString() : 'not-a-delay'
      await route.fulfill({ status: 429, headers, contentType: 'text/html', body: 'Synthetic gateway limit' })
    })
    await page.goto('/receive')
    const start = page.getByRole('button', { name: 'Start session', exact: true })
    await start.press('Enter')
    await expect(page.getByRole('alert')).toHaveText('Too many requests. Wait before starting a new session.')
    const retryAt = await page.evaluate(time => new Date(time).toLocaleTimeString(), deadline)
    await expect(page.getByRole('status')).toHaveText(`Try again at ${retryAt}`)
    await expect(start).toBeDisabled()
    await expect(page.getByTestId('session-code')).toHaveCount(0)
    await noOverflow(page)
    await page.clock.runFor(seconds * 1000 - 1)
    await expect(start).toBeDisabled()
    expect(starts).toBe(1)
    await page.clock.runFor(1)
    await expect(start).toBeEnabled()
    await expect(page.getByRole('status')).toHaveCount(0)
    expect(starts).toBe(1)
    await start.press('Enter')
    await expect(page.getByTestId('session-code')).toBeVisible()
    expect(starts).toBe(2)
    await page.getByRole('button', { name: 'End session', exact: true }).press('Enter')
  })
}
