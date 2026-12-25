import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { accountRequest, create, expect, signIn, signup, test } from './fixtures.js'

// This fixed source filename remains inside the canonical private-report allowlist.
// Obsolete sender UI cases are replaced; sender-controller and transport suites remain required.
test.setTimeout(180_000)
const endpoint = '**/connect-account/glasses/account'
const headers = { 'access-control-allow-origin': 'http://127.0.0.1:4176', 'cache-control': 'no-store' }
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Connect glasses', exact: true })
const trigger = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'Connect glasses', exact: true })
async function popup(page: Page) {
  const url = page.url()
  await trigger(page).click()
  await expect(dialog(page)).toBeVisible()
  await expect(page).toHaveURL(url)
}
async function liveCode(page: Page) {
  const connect = page.getByRole('button', { name: 'Connect glasses', exact: true })
  for (let attempt = 0; attempt < 3; attempt++) {
    await expect(connect).toBeEnabled()
    await connect.press('Enter')
    await expect.poll(async () => await page.getByTestId('glasses-code').isVisible()
      || await page.getByRole('alert').isVisible()).toBe(true)
    if (await page.getByTestId('glasses-code').isVisible()) return page.getByTestId('glasses-code').innerText()
    // Only a definite pre-creation rate rejection permits another explicit test activation.
    expect(await page.getByRole('alert').innerText() === 'Too many requests. Wait before trying again.').toBe(true)
    await expect(connect).toBeEnabled({ timeout: 64_000 })
  }
  throw new Error('Local glasses creation budget did not recover.')
}
async function lookup(page: Page, code: string) {
  await dialog(page).getByRole('textbox', { name: 'Glasses connection code', exact: true }).fill(code)
  await dialog(page).getByRole('button', { name: 'Look up glasses', exact: true }).click()
  await expect(dialog(page).getByRole('region', { name: 'Review glasses access', exact: true })).toBeVisible()
  await expect(dialog(page).getByRole('heading', { name: 'Review account access', exact: true })).toBeFocused()
  await expect(dialog(page).getByRole('textbox', { name: 'Glasses connection code', exact: true })).toHaveCount(0)
  await expect(dialog(page).getByRole('button', { name: 'Look up glasses', exact: true })).toHaveCount(0)
}
async function approve(page: Page) {
  await dialog(page).getByRole('button', { name: 'Approve account access', exact: true }).click()
  await expect(dialog(page).getByRole('region', { name: 'Current glasses approval', exact: true })).toBeVisible()
  await expect(dialog(page).getByRole('button', { name: 'Check approval status', exact: true })).toBeEnabled()
}
async function close(page: Page) {
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
}
async function settings(page: Page) {
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  return page.getByRole('region', { name: 'Connected glasses', exact: true })
}
async function metadata(page: Page, n = 1) {
  const result = await accountRequest(page, 'profiles?select=id')
  const owner = (result.data as { id: string }[])[0]?.id
  if (!owner) throw new Error('Local profile fixture unavailable')
  const now = new Date().toISOString()
  return { id: `dddddddd-dddd-4ddd-8ddd-${String(n).padStart(12, '0')}`, ownerId: owner,
    name: `Synthetic glasses ${n}`, createdAt: now, lastSeenAt: null, revokedAt: null, state: 'connected' }
}

test('connection entry reviews code without saving drafts, correcting invalid symbols or approving automatically', async ({ page }) => {
  await signup(page)
  await create(page, 'Account connection does not save')
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Keep this draft unsaved')
  let writes = 0; let approvals = 0
  page.on('request', request => {
    if (request.method() !== 'POST') return
    if (request.url().endsWith('/rpc/save_script')) writes++
    if (request.url().endsWith('/glasses/account') && request.postDataJSON()?.action === 'approve') approvals++
  })
  await expect(page.getByRole('button', { name: 'Send to Live', exact: true })).toHaveCount(0)
  await popup(page)
  const code = dialog(page).getByRole('textbox', { name: 'Glasses connection code', exact: true })
  const find = dialog(page).getByRole('button', { name: 'Look up glasses', exact: true })
  await expect(code).toBeFocused()
  for (const value of ['', 'ABCDEFGH', 'ABC234XY0', 'ABC234XYI', 'ＡBC234XYZ', 'https://example.invalid/']) {
    await code.fill(value); await expect(find).toBeDisabled()
  }
  await code.fill(''); await code.pressSequentially('abc234xyz'); await expect(code).toHaveValue('ABC 234 XYZ')
  await code.evaluate(input => (input as HTMLInputElement).setSelectionRange(4, 4)); await code.press('Backspace')
  await expect(code).toHaveValue('AB2 34X YZ')
  await code.fill('abc-234-xyz'); await expect(code).toHaveValue('ABC 234 XYZ')
  await code.evaluate(input => (input as HTMLInputElement).setSelectionRange(3, 3)); await code.press('Delete')
  await expect(code).toHaveValue('ABC 34X YZ')
  expect(writes).toBe(0); expect(approvals).toBe(0)
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await close(page); await expect(trigger(page)).toBeFocused()
  await popup(page); await expect(code).toHaveValue(''); await close(page)
  await expect(page.getByLabel('Lyrics or script', { exact: true })).toHaveValue('Keep this draft unsaved')
})

test('explicit approval exposes saved complete writing only and leaves newer drafts and preferences unchanged', async ({ page, glassesPairing }) => {
  const pairing = await glassesPairing()
  await signup(page)
  const text = Array.from({ length: 1201 }, (_, index) => index === 1 ? '' : `Saved cue ${index}`).join('\n')
  const path = await create(page, 'Saved library connection', text)
  const preferences = (await accountRequest(page, 'user_preferences')).data
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Newer unsaved private draft')
  let saves = 0
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/rpc/save_script')) saves++ })
  await popup(page); await lookup(page, pairing.ticket.code)
  await expect(dialog(page)).toContainText('all saved files and folders in this account')
  await expect(dialog(page)).toContainText('read-only')
  await expect(dialog(page)).toContainText('Unsaved drafts are not included')
  await expect(dialog(page)).toContainText('A device name is not proof of identity')
  await expect(dialog(page)).toContainText('until disconnected or revoked')
  await expect(dialog(page)).toContainText('not text already downloaded')
  await approve(page)
  const connection = await pairing.exchange()
  try {
    await connection.me()
    const loaded = await connection.text(path.split('/').at(-1)!)
    expect(loaded.cues.length === 1201 && loaded.cues[1]?.text === '' && loaded.cues[1200]?.text === 'Saved cue 1200').toBe(true)
    expect(saves).toBe(0)
    await dialog(page).getByRole('button', { name: 'Check approval status', exact: true }).click()
    await expect(dialog(page).getByText('Glasses connected to this account.', { exact: true })).toBeVisible()
  } finally { connection.close() }
  await close(page)
  await expect(page.getByLabel('Lyrics or script', { exact: true })).toHaveValue('Newer unsaved private draft')
  expect(JSON.stringify((await accountRequest(page, 'user_preferences')).data) === JSON.stringify(preferences)).toBe(true)
})

test('lost successful approval remains explicitly reconcilable and is not submitted again', async ({ page, glassesPairing }) => {
  const pairing = await glassesPairing(); await signup(page)
  let approvals = 0
  await page.route(endpoint, async route => {
    if (route.request().postDataJSON()?.action !== 'approve') { await route.fallback(); return }
    approvals++
    const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 }); await response.dispose(); await route.abort('failed')
  })
  await popup(page); await lookup(page, pairing.ticket.code); await approve(page)
  await expect(dialog(page)).toContainText('Approval outcome unknown')
  await expect(dialog(page).getByRole('button', { name: 'Approve account access', exact: true })).toHaveCount(0)
  await close(page); await popup(page)
  await dialog(page).getByRole('button', { name: 'Check approval status', exact: true }).click()
  await expect(dialog(page)).toContainText('Account access approved')
  expect(approvals).toBe(1)
  const connection = await pairing.exchange(); await connection.me(); connection.close()
  await dialog(page).getByRole('button', { name: 'Check approval status', exact: true }).click()
  await expect(dialog(page).getByText('Glasses connected to this account.', { exact: true })).toBeVisible()
})

test('closing during lookup discards late review without approval or automatic replay', async ({ page, glassesPairing }) => {
  const pairing = await glassesPairing(); await signup(page)
  let release = () => {}; let entered = () => {}; let approvals = 0
  const held = new Promise<void>(resolve => { release = resolve }); const arrived = new Promise<void>(resolve => { entered = resolve })
  await page.route(endpoint, async route => {
    const action = route.request().postDataJSON()?.action
    if (action === 'approve') approvals++
    if (action !== 'lookup') { await route.fallback(); return }
    const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 }); entered(); await held
    await route.fulfill({ response }).catch(() => {}); await response.dispose()
  })
  try {
    await popup(page)
    await dialog(page).getByLabel('Glasses connection code', { exact: true }).fill(pairing.ticket.code)
    await dialog(page).getByRole('button', { name: 'Look up glasses', exact: true }).click(); await arrived
    await close(page); release(); await page.unrouteAll({ behavior: 'wait' })
    await popup(page)
    await expect(dialog(page).getByRole('region', { name: 'Review glasses access', exact: true })).toHaveCount(0)
    expect(approvals).toBe(0)
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
})

test('a second account cannot claim an already approved glasses request', async ({ page, glassesPairing }) => {
  const pairing = await glassesPairing(); await signup(page)
  await popup(page); await lookup(page, pairing.ticket.code); await approve(page); await close(page)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await signup(page); await popup(page)
  await dialog(page).getByLabel('Glasses connection code', { exact: true }).fill(pairing.ticket.code)
  await dialog(page).getByRole('button', { name: 'Look up glasses', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toContainText('unavailable')
  await expect(dialog(page).getByRole('button', { name: 'Approve account access', exact: true })).toHaveCount(0)
})

test('closing an approved request retains pending management and revoke prevents exchange', async ({ page, glassesPairing }) => {
  const pairing = await glassesPairing(); await signup(page)
  await popup(page); await lookup(page, pairing.ticket.code); await approve(page); await close(page)
  await expect(page.getByRole('complementary', { name: 'Glasses approval notice', exact: true })).toBeVisible()
  await popup(page)
  await dialog(page).getByRole('button', { name: 'Revoke pending connection', exact: true }).click()
  await dialog(page).getByRole('region', { name: 'Confirm pending revocation', exact: true })
    .getByRole('button', { name: 'Confirm revoke', exact: true }).click()
  await expect(dialog(page)).toContainText('connection revoked')
  expect(await pairing.exchange().then(() => false, () => true)).toBe(true)
})

test('settings rename and confirmed revoke operate only on the selected account connection', async ({ page, glassesPairing }) => {
  const pairing = await glassesPairing(); await signup(page)
  await popup(page); await lookup(page, pairing.ticket.code); await approve(page)
  const connection = await pairing.exchange(); await connection.me(); await close(page)
  const section = await settings(page)
  await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
  const row = section.getByRole('listitem', { name: 'Oculyr Live', exact: true })
  await expect(row).toContainText('Connected — authorized')
  await row.getByRole('button', { name: 'Rename glasses', exact: true }).click()
  const rename = page.getByRole('dialog', { name: 'Rename glasses', exact: true })
  await rename.getByLabel('Glasses name', { exact: true }).fill('Renamed display')
  await rename.getByRole('button', { name: 'Save glasses name', exact: true }).click()
  await expect(rename).toHaveCount(0)
  const renamed = section.getByRole('listitem', { name: 'Renamed display', exact: true })
  await renamed.getByRole('button', { name: 'Revoke glasses', exact: true }).click()
  const revoke = page.getByRole('dialog', { name: 'Revoke glasses access', exact: true })
  await revoke.getByRole('button', { name: 'Cancel', exact: true }).click()
  expect((await connection.me()).state).toBe('connected')
  await renamed.getByRole('button', { name: 'Revoke glasses', exact: true }).click()
  await revoke.getByRole('button', { name: 'Confirm revoke', exact: true }).click()
  await expect(revoke).toHaveCount(0); await expect(renamed).toHaveCount(0)
  await expect(section.getByRole('button', { name: 'Refresh connected glasses', exact: true })).toBeFocused()
  await expect(section.getByText('No glasses are connected to this account.', { exact: true })).toBeVisible()
  await expect(section.getByRole('list')).toHaveCount(0)
  await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
  await expect(renamed).toHaveCount(0)
  await expect(section.getByText('No glasses are connected to this account.', { exact: true })).toBeVisible()
  expect(await connection.me().then(() => false, () => true)).toBe(true)
  connection.close()
})

test('settings load errors preserve the workspace and recover only through explicit refresh', async ({ page }) => {
  await signup(page); const section = await settings(page); let reads = 0
  await expect(section.getByRole('button', { name: 'Load more glasses', exact: true })).toHaveCount(0)
  await expect(section.getByRole('list')).toHaveCount(0)
  await page.route(endpoint, async route => {
    if (route.request().postDataJSON()?.action !== 'devices') { await route.fallback(); return }
    reads++; await route.fulfill({ status: 503, headers, json: { error: 'unavailable' } })
  })
  await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
  await expect(section.getByRole('alert')).toContainText('could not be confirmed')
  expect(reads).toBe(1)
  await page.unrouteAll({ behavior: 'wait' })
  await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
  await expect(section.getByText('No glasses are connected to this account.', { exact: true })).toBeVisible()
  await expect(section.getByRole('list')).toHaveCount(0)
  await expect(page.locator('[data-workspace="cloud"]')).toBeVisible()
})

test('device pagination appends complete metadata without reloading or saving writing', async ({ page }) => {
  await signup(page); const first = await metadata(page, 1); const second = await metadata(page, 3)
  const revoked = { ...await metadata(page, 2), state: 'revoked', revokedAt: new Date().toISOString() }
  const section = await settings(page)
  await page.route(endpoint, async route => {
    const body = route.request().postDataJSON() as { action?: string; cursor?: string | null }
    if (body.action !== 'devices') { await route.fallback(); return }
    await route.fulfill({ headers, json: { items: body.cursor ? [second] : [first, revoked], nextCursor: body.cursor ? null : revoked.id } })
  })
  await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
  await expect(section.getByRole('listitem')).toHaveCount(1)
  await section.getByRole('button', { name: 'Load more glasses', exact: true }).click()
  await expect(section.getByRole('listitem')).toHaveCount(2)
  await expect(section.getByRole('listitem', { name: revoked.name, exact: true })).toHaveCount(0)
  await expect(section.getByRole('button', { name: 'Load more glasses', exact: true })).toHaveCount(0)
  await expect(section.getByRole('button', { name: 'Refresh connected glasses', exact: true })).toBeFocused()
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
})

test('revoked-only pages hide rows without concealing later connections or loading automatically', async ({ page }) => {
  await signup(page); const first = await metadata(page, 1); const second = await metadata(page, 2)
  const revoked = { ...first, state: 'revoked', revokedAt: new Date().toISOString() }
  const section = await settings(page); let reads = 0
  await page.route(endpoint, async route => {
    const body = route.request().postDataJSON() as { action?: string; cursor?: string | null }
    if (body.action !== 'devices') { await route.fallback(); return }
    reads++
    await route.fulfill({ headers, json: { items: [body.cursor ? second : revoked], nextCursor: body.cursor ? null : first.id } })
  })
  await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
  await expect(section.getByText('No glasses are connected to this account.', { exact: true })).toBeVisible()
  await expect(section.getByRole('list')).toHaveCount(0)
  const more = section.getByRole('button', { name: 'Load more glasses', exact: true })
  await expect(more).toBeEnabled(); expect(reads).toBe(1)
  await more.click()
  await expect(section.getByRole('listitem', { name: second.name, exact: true })).toBeVisible()
  await expect(section.getByRole('listitem')).toHaveCount(1)
  await expect(section.getByText('No glasses are connected to this account.', { exact: true })).toHaveCount(0)
  await expect(more).toHaveCount(0); expect(reads).toBe(2)
  await expect(section.getByRole('button', { name: 'Refresh connected glasses', exact: true })).toBeFocused()
})

test('code lookup cooldown is respected without automatic retry', async ({ page }) => {
  await signup(page); await page.clock.install(); let lookups = 0
  await page.route(endpoint, async route => {
    if (route.request().postDataJSON()?.action !== 'lookup') { await route.fallback(); return }
    lookups++; await route.fulfill({ status: 429, headers: { ...headers, 'retry-after': '1', 'access-control-expose-headers': 'Retry-After' }, json: { error: 'rate_limited' } })
  })
  await popup(page)
  await dialog(page).getByLabel('Glasses connection code', { exact: true }).fill('ABC234XYZ')
  const find = dialog(page).getByRole('button', { name: 'Look up glasses', exact: true })
  await find.click(); await expect(find).toBeDisabled()
  expect(lookups).toBe(1)
  await page.clock.runFor(1001); await expect(find).toBeEnabled(); expect(lookups).toBe(1)
})

test('expired review cannot approve and changing code invalidates the captured request', async ({ page }) => {
  await signup(page); await page.clock.install(); let approvals = 0
  await page.route(endpoint, async route => {
    const action = route.request().postDataJSON()?.action
    if (action === 'approve') approvals++
    if (action !== 'lookup') { await route.fallback(); return }
    await route.fulfill({ headers, json: { id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', name: 'Synthetic request', expiresAt: new Date(Date.now() + 60_000).toISOString() } })
  })
  await popup(page); await lookup(page, 'ABC234XYZ')
  await dialog(page).getByRole('button', { name: 'Change code', exact: true }).click()
  await expect(dialog(page).getByLabel('Glasses connection code', { exact: true })).toBeFocused()
  await expect(dialog(page).getByLabel('Glasses connection code', { exact: true })).toHaveValue('ABC 234 XYZ')
  await expect(dialog(page).getByRole('region', { name: 'Review glasses access', exact: true })).toHaveCount(0)
  await dialog(page).getByLabel('Glasses connection code', { exact: true }).fill('234ABCXYZ')
  await expect(dialog(page).getByRole('button', { name: 'Approve account access', exact: true })).toHaveCount(0)
  await lookup(page, 'ABC234XYZ'); await page.clock.fastForward(60_001)
  await expect(dialog(page).getByRole('button', { name: 'Approve account access', exact: true })).toHaveCount(0)
  await expect(dialog(page).getByLabel('Glasses connection code', { exact: true })).toBeFocused()
  expect(approvals).toBe(0)
})

test('logout clears code review and a different account never inherits connection metadata', async ({ page }) => {
  const email = await signup(page); await popup(page)
  await dialog(page).getByLabel('Glasses connection code', { exact: true }).fill('ABC234XYZ')
  await close(page)
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await signup(page); await popup(page)
  await expect(dialog(page).getByLabel('Glasses connection code', { exact: true })).toHaveValue('')
  await close(page)
  const section = await settings(page)
  await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
  await expect(section.getByText('No glasses are connected to this account.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await signIn(page, email)
  await expect(page.locator('[data-workspace="cloud"]')).toBeVisible()
})

test('renaming or revoking with a lost response never claims an unacknowledged result', async ({ page }) => {
  await signup(page); const device = await metadata(page); const section = await settings(page)
  await page.route(endpoint, async route => {
    const action = route.request().postDataJSON()?.action
    if (action === 'devices') { await route.fulfill({ headers, json: { items: [device], nextCursor: null } }); return }
    await route.fulfill({ status: 503, headers, json: { error: 'unavailable' } })
  })
  await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
  const row = section.getByRole('listitem', { name: device.name, exact: true })
  await row.getByRole('button', { name: 'Rename glasses', exact: true }).click()
  const rename = page.getByRole('dialog', { name: 'Rename glasses', exact: true })
  await rename.getByLabel('Glasses name', { exact: true }).fill('Unconfirmed name')
  await rename.getByRole('button', { name: 'Save glasses name', exact: true }).click()
  await expect(rename.getByRole('alert')).toContainText('could not be confirmed')
  await rename.getByRole('button', { name: 'Cancel', exact: true }).click()
  await expect(row).toContainText(device.name)
  await row.getByRole('button', { name: 'Revoke glasses', exact: true }).click()
  const revoke = page.getByRole('dialog', { name: 'Revoke glasses access', exact: true })
  await revoke.getByRole('button', { name: 'Confirm revoke', exact: true }).click()
  await expect(revoke.getByRole('alert')).toContainText('could not be confirmed')
  await expect(row).toBeVisible()
  await expect(row).toContainText('Connected — authorized')
  await expect(section.getByText('No glasses are connected to this account.', { exact: true })).toHaveCount(0)
  await expect(row.getByText('Revoked', { exact: true })).toHaveCount(0)
})

test('real Studio approval connects Live to saved library and Studio revocation removes future access', { tag: '@cross-app' }, async ({ page, context }) => {
  await signup(page); const path = await create(page, 'Cross-app saved text', 'First\n\nLast')
  const live = await context.newPage()
  try {
    // Studio retains its project's phone/desktop viewport; Live represents the glasses display.
    await live.setViewportSize({ width: 600, height: 600 })
    await live.goto('http://127.0.0.1:4177/')
    await live.bringToFront()
    await expect.poll(() => live.evaluate(() => document.visibilityState)).toBe('visible')
    const code = await liveCode(live)
    await page.bringToFront(); await popup(page); await lookup(page, code); await approve(page); await close(page)
    await live.bringToFront()
    const list = live.getByRole('region', { name: 'Saved library', exact: true })
    await expect(list).toBeVisible()
    await list.getByRole('button', { name: 'Cross-app saved text Speech', exact: true }).click()
    await expect.poll(() => new URL(live.url()).pathname === path).toBe(true)
    await live.getByRole('button', { name: /^Manual\b/ }).press('Enter')
    await expect(live.getByTestId('current-cue')).toHaveText('First')
    await live.getByRole('banner').getByRole('link', { name: 'Oculyr Live Home', exact: true }).press('Enter')
    await expect(list).toBeVisible()
    await page.bringToFront(); const section = await settings(page)
    await section.getByRole('button', { name: 'Refresh connected glasses', exact: true }).click()
    await section.getByRole('listitem', { name: 'Oculyr Live', exact: true }).getByRole('button', { name: 'Revoke glasses', exact: true }).click()
    await page.getByRole('dialog', { name: 'Revoke glasses access', exact: true }).getByRole('button', { name: 'Confirm revoke', exact: true }).click()
    await live.bringToFront(); await live.getByRole('button', { name: 'Refresh library', exact: true }).click()
    await expect(live.getByRole('button', { name: 'Connect glasses', exact: true })).toBeVisible()
    expect(await live.evaluate(() => localStorage.length)).toBe(0)
    await expect(live.getByTestId('current-cue')).toHaveCount(0)
  } finally { await live.close() }
})
