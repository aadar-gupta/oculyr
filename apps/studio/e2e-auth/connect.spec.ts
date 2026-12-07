import AxeBuilder from '@axe-core/playwright'
import { execFileSync } from 'node:child_process'
import { ConnectClient, ConnectError } from '@oculyr/api-client'
import type { Page } from '@playwright/test'
import { expect, saved, signIn, signup, test } from './fixtures.js'

const endpoint = 'http://127.0.0.1:55321/functions/v1/connect-account'
async function startDevice(name: string) {
  let status = 0
  const client = new ConnectClient({ projectUrl: 'http://127.0.0.1:55321',
    publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, allowLocalhost: true,
    fetch: async (input, init) => { const response = await fetch(input, init); status = response.status; return response },
  })
  let failure: ConnectError | undefined
  try { return await client.startPairing(name) }
  catch (error) { if (error instanceof ConnectError) failure = error }
  throw new Error(`Local test pairing failed (${failure?.kind ?? 'unknown'}, HTTP ${status}); sensitive details withheld.`, { cause: failure })
}
async function settings(page: Page) {
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Refresh devices', exact: true })).toBeEnabled()
}
async function review(page: Page, code: string) {
  await page.getByLabel('Device pairing code').fill(code)
  await page.getByRole('button', { name: 'Review device', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Approve this device?' })).toBeVisible()
}
async function accountStatus(page: Page, path: string, body: unknown) {
  return page.evaluate(async ({ url, key, body }) => {
    const storageKey = Object.keys(localStorage).find(key => key.startsWith('oculyr.studio.auth.') && !key.endsWith('code-verifier'))!
    const session = JSON.parse(localStorage.getItem(storageKey)!) as { access_token: string }
    const response = await fetch(url, { method: 'POST', headers: {
      apikey: key, authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json',
    }, body: JSON.stringify(body) })
    await response.body?.cancel()
    return response.status
  }, { url: endpoint + path, key: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, body })
}

test('real Connect review, exchange, rename, revoke and account isolation', async ({ page, browser }) => {
  const email = await signup(page)
  const pending = await startDevice('Stage display')
  let session
  try {
    await settings(page)
    await expect(page.getByText('No devices approved for this account.', { exact: true })).toBeVisible()
    await review(page, pending.ticket.code.toLowerCase())
    await expect(page.getByRole('dialog')).toContainText('Stage display')
    await expect(page.getByRole('dialog')).toContainText('device name alone does not verify')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Review device', exact: true })).toBeFocused()
    expect((await pending.poll()).status).toBe('pending')
    await review(page, pending.ticket.code)
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    await page.getByRole('button', { name: 'Approve device', exact: true }).press('Enter')
    await expect(page.getByText('Approved — awaiting exchange', { exact: true })).toBeVisible()
    await expect(page.getByText('Last seen: Never seen', { exact: true })).toBeVisible()
    const other = await browser.newContext()
    try {
      const b = await other.newPage(); await signup(b); await settings(b)
      await expect(b.getByText('No devices approved for this account.', { exact: true })).toBeVisible()
      expect(await accountStatus(b, '/approve', { id: pending.ticket.id, code: pending.ticket.code })).toBe(404)
      await b.getByLabel('Device pairing code').fill(pending.ticket.code)
      await b.getByRole('button', { name: 'Review device', exact: true }).click()
      await expect(b.getByRole('alert')).toContainText('unavailable')
      await expect(b.getByRole('dialog')).toHaveCount(0)
      session = await pending.exchange()
      expect(await accountStatus(b, `/devices/${session.device.id}/revoke`, {})).toBe(404)
    } finally { await other.close() }
    await session.me()
    await page.getByRole('button', { name: 'Refresh devices', exact: true }).click()
    await expect(page.getByText('Paired', { exact: true })).toBeVisible()
    await expect(page.getByText('Last seen: Never seen', { exact: true })).toHaveCount(0)
    await page.getByRole('button', { name: 'Rename Stage display', exact: true }).click()
    await page.getByLabel('Device name', { exact: true }).fill('Tour display')
    await page.getByRole('button', { name: 'Save device name', exact: true }).press('Enter')
    await expect(page.getByRole('heading', { name: 'Tour display', exact: true })).toBeVisible()
    expect((await session.me()).name).toBe('Tour display')
    const initialTheme = await page.locator('.studio-app').getAttribute('data-theme')
    await page.getByRole('button', { name: /Switch to (light|dark) theme/ }).click()
    await expect(page.locator('.studio-app')).toHaveAttribute('data-theme', initialTheme === 'light' ? 'dark' : 'light')
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.getByRole('button', { name: 'Revoke Tour display', exact: true }).click()
    await expect(page.getByRole('dialog')).toContainText('cannot erase texts')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    expect((await session.me()).state).toBe('paired')
    await page.getByRole('button', { name: 'Revoke Tour display', exact: true }).click()
    await page.getByRole('button', { name: 'Confirm revocation', exact: true }).click()
    await expect(page.getByText('Revoked', { exact: true })).toBeVisible()
    const denial = await session.me().then(() => 'accepted', error => error instanceof Error ? error.message : 'unknown')
    expect(denial).toContain('authorization is required')
    await page.reload(); await saved(page)
    await expect(page.getByText('Revoked', { exact: true })).toBeVisible()
    await page.getByLabel('Device pairing code').fill(pending.ticket.code)
    await page.getByRole('button', { name: 'Review device', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('unavailable')
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
    await expect(page.getByText('Tour display', { exact: true })).toHaveCount(0)
    expect(await page.evaluate(() => localStorage.getItem('oculyr.studio.workspace.v1'))).toBeNull()
    await signIn(page, email); await settings(page)
    await expect(page.getByText('Revoked', { exact: true })).toBeVisible()
  } finally { pending.cancel(); session?.disconnect() }
})

test('real expired codes, local expiry and browser-visible server cooldowns', async ({ page }) => {
  await signup(page); await settings(page)
  const pending = await startDevice('Expiry display')
  try {
    await review(page, pending.ticket.code)
    if (!/^[a-f0-9-]{36}$/i.test(pending.ticket.id)) throw new Error('Invalid local expiry fixture')
    execFileSync('docker', ['exec', 'supabase_db_oculyr-local', 'psql', '-X', '-U', 'postgres',
      '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
      `update private.pairing_requests set created_at=clock_timestamp()-interval '2 minutes',
       expires_at=clock_timestamp()-interval '1 minute' where id='${pending.ticket.id}';`],
    { stdio: 'ignore', env: { PATH: process.env.PATH, HOME: process.env.HOME, DOCKER_HOST: process.env.DOCKER_HOST, DOCKER_CONTEXT: process.env.DOCKER_CONTEXT } })
    await page.getByRole('button', { name: 'Approve device', exact: true }).click()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText('unavailable')
    await page.clock.setFixedTime(new Date(Date.now() + 601_000))
    await expect(page.getByRole('button', { name: 'Approve device', exact: true })).toBeDisabled()
    await expect(page.getByRole('dialog')).toContainText('Pairing expired')
    await page.clock.setFixedTime(new Date())
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.getByLabel('Device pairing code').fill(pending.ticket.code)
    await page.getByRole('button', { name: 'Review device', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('unavailable')
    let limited = false
    let serverWait = 0
    for (let attempt = 0; attempt < 12; attempt++) {
      const response = page.waitForResponse(response => response.url() === endpoint + '/devices' && response.request().method() === 'GET')
      await page.getByRole('button', { name: 'Refresh devices', exact: true }).click()
      const result = await response
      if (result.status() === 429) { limited = true; serverWait = Number(result.headers()['retry-after']); break }
      await expect(page.getByRole('button', { name: 'Refresh devices', exact: true })).toBeEnabled()
    }
    expect(limited).toBe(true)
    expect(serverWait > 0).toBe(true)
    await expect(page.getByText(`Connect cooldown: ${serverWait} seconds remaining.`, { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Refresh devices', exact: true })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Review device', exact: true })).toBeDisabled()
    await page.getByRole('link', { name: 'Oculyr Studio library', exact: true }).click()
    await page.getByRole('link', { name: 'Settings', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Refresh devices', exact: true })).toBeDisabled()
  } finally { pending.cancel() }
})

test('offline metadata is truthful and late private responses cannot survive sign-out', async ({ page, context }) => {
  const email = await signup(page); await settings(page)
  await expect(page.getByText('No devices approved for this account.', { exact: true })).toBeVisible()
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Refresh devices', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Connect is unavailable')
  await expect(page.getByText('Showing previously fetched device metadata. Refresh failed.', { exact: true })).toBeVisible()
  await context.setOffline(false)
  let release: () => void = () => {}
  let entered: () => void = () => {}
  const waiting = new Promise<void>(resolve => { release = resolve })
  const started = new Promise<void>(resolve => { entered = resolve })
  await page.route('**/functions/v1/connect-account/lookup', async route => {
    if (route.request().method() === 'OPTIONS') { await route.continue(); return }
    entered()
    await waiting
    await route.fulfill({ json: { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', name: 'Late private display', expiresAt: new Date(Date.now() + 60_000).toISOString() } }).catch(() => {})
  })
  await page.getByLabel('Device pairing code').fill('ABCDEF23')
  await page.getByRole('button', { name: 'Review device', exact: true }).click()
  await started
  await expect(page.getByRole('button', { name: 'Review device', exact: true })).toBeDisabled()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
  release()
  await page.unrouteAll({ behavior: 'wait' })
  await expect(page.getByText('Late private display', { exact: true })).toHaveCount(0)
  const denied = await fetch(endpoint + '/approve', { method: 'POST', headers: {
    apikey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY!, 'content-type': 'application/json',
  }, body: JSON.stringify({ id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', code: 'ABCDEF23' }) })
  expect(denied.status).toBe(401); await denied.body?.cancel()
  await signIn(page, email); await settings(page)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('Late private display', { exact: true })).toHaveCount(0)
})
