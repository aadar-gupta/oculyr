import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { accountRequest, create, expect, expireLiveSession, library, liveOptions, saved, signIn, signup, test } from './fixtures.js'

// Keep the fixed source filename for the protected metadata-only reporter.
test.setTimeout(180_000)
const endpoint = '**/connect-account/handoffs/attach'
const lookup = '**/connect-account/handoffs/lookup'
const trigger = (page: Page) => page.getByRole('button', { name: 'Send to Live', exact: true })
const dialog = (page: Page) => page.getByRole('dialog', { name: 'Send to Live', exact: true })
async function popup(page: Page) {
  const url = page.url()
  await trigger(page).click(); await expect(dialog(page)).toBeVisible()
  await expect(page).toHaveURL(url)
}
async function submit(page: Page, code: string) {
  await dialog(page).getByRole('textbox', { name: 'Live session code', exact: true }).fill(code)
  await dialog(page).getByRole('button', { name: 'Send to Live', exact: true }).click()
}
async function sent(page: Page) {
  await expect(dialog(page).getByText('Waiting for Live — last checked', { exact: true })).toBeVisible()
}
async function close(page: Page) { await page.keyboard.press('Escape'); await expect(dialog(page)).toHaveCount(0) }
async function setTabHidden(page: Page, hidden: boolean) {
  await page.evaluate(value => {
    if (value) Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    else Reflect.deleteProperty(document, 'hidden')
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)
}
async function cancel(page: Page) {
  await dialog(page).getByRole('button', { name: 'Cancel delivery', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Confirm delivery cancellation' })).toHaveCount(0)
  await expect(dialog(page).getByRole('listitem')).toHaveCount(0)
}
async function lines(page: Page, path: string) {
  const result: string[] = []
  for (let offset = 0; offset <= 5000; offset += 1000) {
    const response = await accountRequest(page,
      `script_lines?script_id=eq.${path.split('/').at(-1)}&order=position&limit=1000&offset=${offset}`)
    if (response.status !== 200 || !Array.isArray(response.data)) throw new Error('Local cue read failed; contents withheld.')
    const batch = response.data as { text: string }[]
    if (result.length + batch.length > 5000) throw new Error('Local cue collection exceeds the validated bound.')
    result.push(...batch.map(cue => cue.text))
    if (batch.length < 1000) return result
  }
  throw new Error('Local cue pagination did not finish.')
}

test('sender exists only on the text page and opening or invalid code entry never saves or sends', async ({ page }) => {
  await signup(page); await expect(trigger(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(trigger(page)).toHaveCount(0); await expect(page.getByLabel('Text for this session')).toHaveCount(0)
  await create(page, 'Editor-only sender')
  for (const name of ['Duplicate', 'Preview', 'Generate QR code']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Unsaved intentional draft')
  let requests = 0
  page.on('request', request => {
    if (request.method() === 'POST' && /\/(?:rpc\/save_script|connect-account\/handoffs\/(?:lookup|attach))$/.test(request.url())) requests++
  })
  await popup(page)
  const code = dialog(page).getByRole('textbox', { name: 'Live session code', exact: true })
  await expect(code).toBeFocused()
  for (const value of ['', 'ABCDEFGH', 'ABC234XY0', 'ABC234XYI', 'ＡBC234XYZ', 'https://example.invalid/']) {
    await code.fill(value); await expect(dialog(page).getByRole('button', { name: 'Send to Live', exact: true })).toBeDisabled()
  }
  await code.fill('')
  await code.pressSequentially('abc234xyz')
  await expect(code).toHaveValue('ABC 234 XYZ')
  await expect(dialog(page).getByRole('button', { name: 'Send to Live', exact: true })).toBeEnabled()
  await expect(dialog(page).getByRole('button', { name: 'Send to Live', exact: true })).toHaveText('')
  await code.evaluate(input => (input as HTMLInputElement).setSelectionRange(4, 4))
  await code.press('Backspace')
  await expect(code).toHaveValue('AB2 34X YZ')
  await code.fill('abc-234-xyz')
  await expect(code).toHaveValue('ABC 234 XYZ')
  await code.evaluate(input => (input as HTMLInputElement).setSelectionRange(3, 3))
  await code.press('Delete')
  await expect(code).toHaveValue('ABC 34X YZ')
  await code.fill('abc234xyz')
  await code.selectText()
  await code.pressSequentially('234abcxyz')
  await expect(code).toHaveValue('234 ABC XYZ')
  await setTabHidden(page, true)
  await setTabHidden(page, false)
  await expect(dialog(page)).toBeVisible()
  await expect(code).toHaveValue('234 ABC XYZ')
  const dimensions = await dialog(page).evaluate(element => ({ width: element.getBoundingClientRect().width, viewport: innerWidth }))
  expect(dimensions.width >= Math.min(650, dimensions.viewport * .9)).toBe(true)
  expect(requests).toBe(0)
  expect((await new AxeBuilder({ page }).analyze()).violations.length).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await close(page); await expect(trigger(page)).toBeFocused()
  await popup(page); await expect(code).toHaveValue('')
  await close(page)
})

test('Save and send persists a dirty complete 1201-cue snapshot and later edits cannot alter delivery', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  await signup(page)
  const path = await create(page, 'Session song')
  const text = Array.from({ length: 1201 }, (_, index) => index === 1 ? '' : `Session line ${index}`).join('\n')
  await page.getByLabel('Lyrics or script', { exact: true }).fill(text)
  await page.getByRole('tab', { name: 'Time', exact: true }).click()
  await page.getByLabel('Seconds per cue', { exact: true }).fill('1.2345')
  await page.getByLabel('Seconds per cue', { exact: true }).press('Tab')
  await page.getByLabel('Text type', { exact: true }).selectOption('song')
  await page.getByRole('spinbutton', { name: 'BPM', exact: true }).fill('93')
  await page.getByRole('spinbutton', { name: 'BPM', exact: true }).press('Tab')
  await page.getByLabel('Beats per cue', { exact: true }).fill('0.5')
  await page.getByLabel('Beats per cue', { exact: true }).press('Tab')
  let writes = 0; let sends = 0
  page.on('request', request => {
    if (request.method() !== 'POST') return
    if (request.url().endsWith('/rpc/save_script')) writes++
    if (request.url().endsWith('/handoffs/attach')) sends++
  })
  await popup(page)
  const grouped = receiver.ticket.code.toLowerCase().replace(/(...)(...)(...)/, '$1 $2 $3')
  await submit(page, grouped); await sent(page)
  expect(writes).toBe(1); expect(sends).toBe(1)
  await expect(dialog(page).getByText(/Captured text saved as version/)).toBeVisible()
  await close(page)
  expect((await lines(page, path)).join('\n') === text).toBe(true)
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Changed after sending'); await saved(page)
  const loaded = await receiver.consume()
  try {
    expect(loaded.script?.id === path.split('/').at(-1)).toBe(true)
    expect(loaded.script?.cues.length).toBe(1201)
    expect(loaded.script?.cues[1]?.text === '').toBe(true)
    expect(loaded.script?.presets.bpm.bpm).toBe(93)
    expect(loaded.script?.presets.bpm.beatsPerCue).toBe(0.5)
    expect(loaded.script?.presets.time.durationMs).toBe(1234.5)
    expect(loaded.script?.cues[1200]?.text === 'Session line 1200').toBe(true)
  } finally { loaded.end() }
  await popup(page); await cancel(page)
  await expect(dialog(page).getByText('Delivery consumed. Playback is not confirmed; end downloaded text in Live.', { exact: true })).toBeVisible()
  await expect(dialog(page).getByRole('listitem')).toHaveCount(0)
  await expect(dialog(page).getByText('Delivery cancelled', { exact: true })).toHaveCount(0)
})

test('sending one text never saves another dirty project', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  await signup(page); const a = await create(page, 'Text A', 'A saved'); const b = await create(page, 'Text B', 'B saved')
  await library(page); await page.getByRole('link', { name: /^Text A/ }).click()
  await page.getByLabel('Lyrics or script', { exact: true }).fill('A stays unsaved')
  await library(page); await page.getByRole('link', { name: /^Text B/ }).click()
  await page.getByLabel('Lyrics or script', { exact: true }).fill('B saved by send')
  await popup(page); await submit(page, receiver.ticket.code); await sent(page)
  expect(await lines(page, a)).toEqual(['A saved'])
  expect(await lines(page, b)).toEqual(['B saved by send'])
  await close(page); await library(page)
  await expect(page.getByRole('button', { name: 'Save text Text A', exact: true })).toBeVisible()
  const loaded = await receiver.consume()
  try {
    const received = loaded.script
    expect(received !== null && received.id === b.split('/').at(-1) && received.cues[0]?.text === 'B saved by send').toBe(true)
  }
  finally { loaded.end() }
  await page.getByRole('link', { name: /^Text B/ }).click()
  await popup(page)
  await dialog(page).getByRole('button', { name: 'Check status', exact: true }).click()
  await expect(page.getByRole('region', { name: 'Confirm delivery cancellation' })).toHaveCount(0)
  await expect(dialog(page).getByRole('listitem')).toHaveCount(0)
  await expect(dialog(page).getByText('Delivery consumed. Playback is not confirmed; end downloaded text in Live.', { exact: true })).toBeVisible()
})

test('a brand-new unsaved text is created by Save and send', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  await signup(page); await page.getByRole('button', { name: 'New text', exact: true }).click()
  await page.getByLabel('Text title').fill('Created by sending'); await page.getByLabel('Text title').press('Tab')
  const path = new URL(page.url()).pathname
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Not previously saved')
  expect((await accountRequest(page, 'scripts?id=eq.' + path.split('/').at(-1))).data).toEqual([])
  await popup(page); await submit(page, receiver.ticket.code); await sent(page)
  const loaded = await receiver.consume()
  try { expect(loaded.script?.title === 'Created by sending' && loaded.script.cues[0]?.text === 'Not previously saved').toBe(true) }
  finally { loaded.end() }
})

test('Save and send waits for an older in-flight save and then acknowledges the captured newer draft', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  await signup(page); await create(page, 'In-flight save')
  let release = () => {}; let entered = () => {}; let writes = 0; let sends = 0
  const held = new Promise<void>(resolve => { release = resolve }); const started = new Promise<void>(resolve => { entered = resolve })
  await page.route('**/rest/v1/rpc/save_script', async route => {
    writes++; if (writes === 1) { entered(); await held }
    await route.continue()
  })
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/handoffs/attach')) sends++ })
  try {
    await page.getByLabel('Lyrics or script', { exact: true }).fill('Older captured save')
    await page.getByRole('button', { name: 'Save text', exact: true }).click(); await started
    await page.getByLabel('Lyrics or script', { exact: true }).fill('Intended newer draft')
    await popup(page); await submit(page, receiver.ticket.code)
    await expect(dialog(page).getByText('Saving this text…', { exact: true })).toBeVisible()
    expect(sends).toBe(0)
    release(); await sent(page)
    expect(writes).toBe(2); expect(sends).toBe(1)
    const loaded = await receiver.consume()
    try { expect(loaded.script?.cues[0]?.text === 'Intended newer draft').toBe(true) } finally { loaded.end() }
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
})

test('a failed save retains writing and prevents lookup or attachment', async ({ page }) => {
  await signup(page); await create(page, 'Failed save')
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Retain this draft')
  let contacts = 0
  page.on('request', request => { if (/\/connect-account\/handoffs\/(?:lookup|attach)$/.test(request.url())) contacts++ })
  await page.route('**/rest/v1/rpc/save_script', route => route.fulfill({ status: 503, json: { message: 'Unavailable' } }))
  await popup(page); await submit(page, 'ABC234XYZ')
  await expect(dialog(page).getByRole('alert')).toContainText(/save/i)
  expect(contacts).toBe(0)
  await close(page); await expect(page.getByLabel('Lyrics or script', { exact: true })).toHaveValue('Retain this draft')
})

test('another tab save causes a conflict instead of sending a stale or different snapshot', async ({ page, context }) => {
  await signup(page); const path = await create(page, 'Versioned text')
  const other = await context.newPage(); await other.goto(path); await saved(other)
  await other.getByLabel('Text description', { exact: true }).fill('Saved in another tab'); await saved(other); await other.close()
  await page.getByLabel('Lyrics or script', { exact: true }).fill('Local conflicting draft')
  let sends = 0
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/handoffs/attach')) sends++ })
  await popup(page); await submit(page, 'ABC234XYZ')
  await expect(dialog(page).getByRole('alert')).toContainText(/save/i)
  expect(sends).toBe(0)
})

test('over-limit text still saves unchanged but cannot attach until manually split', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  await signup(page); const path = await create(page, 'Line readability')
  const text = '🙂'.repeat(80) + '\n\n' + '界'.repeat(81)
  await page.getByLabel('Lyrics or script', { exact: true }).fill(text)
  let sends = 0
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/handoffs/attach')) sends++ })
  await popup(page); await submit(page, receiver.ticket.code)
  await expect(dialog(page).getByRole('alert')).toContainText('80 characters')
  expect((await lines(page, path)).join('\n') === text).toBe(true); expect(sends).toBe(0)
  await close(page)
  await page.getByLabel('Lyrics or script', { exact: true }).fill('🙂'.repeat(80) + '\n\n' + '界'.repeat(40) + '\n' + '界'.repeat(41))
  await popup(page); await submit(page, receiver.ticket.code); await sent(page)
  const loaded = await receiver.consume()
  try { expect(loaded.script?.cues.length === 4 && loaded.script.cues[1]?.text === '').toBe(true) } finally { loaded.end() }
})

test('uncertain attachment retains a text-scoped status and cancellation target without replay', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  await signup(page); await create(page, 'Uncertain delivery')
  let sends = 0; let posts = 0
  let dropped!: (succeeded: boolean) => void
  const lostResponse = new Promise<boolean>(resolve => { dropped = resolve })
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/handoffs/attach')) posts++
  })
  await page.route(endpoint, async route => {
    if (route.request().method() !== 'POST') { await route.continue(); return }
    sends++
    let succeeded = false
    try {
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
      succeeded = response.status() === 200
      await response.dispose(); await route.abort('failed')
    } finally { dropped(succeeded) }
  })
  try {
    await popup(page); await submit(page, receiver.ticket.code)
    expect(await lostResponse).toBe(true)
    await expect(dialog(page).getByText('Delivery status unknown — check status', { exact: true })).toBeVisible()
    await expect(dialog(page).getByRole('button', { name: 'Check status', exact: true })).toBeEnabled()
    await page.unrouteAll({ behavior: 'wait' }); await close(page); await popup(page)
    expect(sends).toBe(1); expect(posts).toBe(1)
    await expect(dialog(page).getByRole('textbox', { name: 'Live session code', exact: true })).toHaveCount(0)
    await expect(dialog(page).getByRole('button', { name: 'Send to Live', exact: true })).toHaveCount(0)
    await expect(dialog(page).getByRole('listitem')).toHaveCount(1)
    expect(posts).toBe(1)
    await dialog(page).getByRole('button', { name: 'Check status', exact: true }).click(); await sent(page)
    await setTabHidden(page, true)
    await setTabHidden(page, false)
    await sent(page)
    await expect(dialog(page).getByRole('textbox', { name: 'Live session code', exact: true })).toHaveCount(0)
    await cancel(page); await expect(dialog(page).getByText('Delivery cancelled.', { exact: true })).toBeVisible()
    await expect(dialog(page).getByRole('textbox', { name: 'Live session code', exact: true })).toBeEnabled()
    expect(posts).toBe(1)
    expect(await receiver.consume().then(value => { value.end(); return false }, () => true)).toBe(true)
  } finally { await page.unrouteAll({ behavior: 'wait' }) }
})

test('closing during lookup prevents attachment and clears the entered code', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  await signup(page); await create(page, 'Dismissed lookup')
  let release = () => {}; let entered = () => {}; let sends = 0
  const held = new Promise<void>(resolve => { release = resolve }); const started = new Promise<void>(resolve => { entered = resolve })
  await page.route(lookup, async route => {
    const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 }); entered(); await held
    await route.fulfill({ response }).catch(() => {}); await response.dispose()
  })
  page.on('request', request => { if (request.url().endsWith('/handoffs/attach')) sends++ })
  try {
    await popup(page); await submit(page, receiver.ticket.code); await started; await close(page)
    release(); await page.unrouteAll({ behavior: 'wait' })
    await popup(page)
    await expect(dialog(page).getByRole('textbox', { name: 'Live session code', exact: true })).toHaveValue('')
    expect(sends).toBe(0); await expect(dialog(page).getByRole('listitem')).toHaveCount(0)
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
})

test('an expired real receiver code cannot attach private text', async ({ page, liveSession }) => {
  const receiver = await liveSession(); await expireLiveSession(receiver)
  await signup(page); await create(page, 'Expired receiver')
  let sends = 0
  page.on('request', request => { if (request.url().endsWith('/handoffs/attach')) sends++ })
  await popup(page); await submit(page, receiver.ticket.code)
  await expect(dialog(page).getByRole('alert')).toBeVisible()
  expect(sends).toBe(0)
})

test('receipts stay scoped to their text and disappear on logout', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  const email = await signup(page); await create(page, 'Private sender title')
  await popup(page); await submit(page, receiver.ticket.code); await sent(page); await close(page)
  await create(page, 'Another text'); await popup(page)
  await expect(dialog(page)).not.toContainText('Private sender title')
  await close(page); await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Studio' })).toBeVisible()
  await signIn(page, email); await page.getByRole('link', { name: /^Private sender title/ }).click(); await popup(page)
  await expect(dialog(page).getByRole('listitem')).toHaveCount(0)
})

test('a different account cannot manage another sender receipt', async ({ page, liveSession }) => {
  const receiver = await liveSession()
  await signup(page); await create(page, 'Owner-only delivery'); await popup(page); await submit(page, receiver.ticket.code); await sent(page)
  await close(page); await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await signup(page)
  const status = await page.evaluate(async ({ id, key }) => {
    const sessionKey = Object.keys(localStorage).find(name => name.startsWith('oculyr.studio.auth.') && !name.endsWith('code-verifier'))!
    const token = (JSON.parse(localStorage.getItem(sessionKey)!) as { access_token: string }).access_token
    return (await fetch(`http://127.0.0.1:55321/functions/v1/connect-account/handoffs/${id}/status`, {
      method: 'POST', headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
    })).status
  }, { id: receiver.ticket.id, key: liveOptions.publishableKey })
  expect(status).toBe(404)
})

test('a real lookup cooldown survives editor navigation without saving unrelated data', async ({ page }) => {
  await signup(page); await create(page, 'Cooldown text')
  const status = await page.evaluate(async key => {
    const sessionKey = Object.keys(localStorage).find(name => name.startsWith('oculyr.studio.auth.') && !name.endsWith('code-verifier'))!
    const token = (JSON.parse(localStorage.getItem(sessionKey)!) as { access_token: string }).access_token
    let status = 0
    for (let attempt = 0; attempt < 11; attempt++) {
      const response = await fetch('http://127.0.0.1:55321/functions/v1/connect-account/handoffs/lookup', {
        method: 'POST', headers: { apikey: key, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: 'ABC234XYZ' }),
      })
      status = response.status
      await response.body?.cancel()
      if (status === 429) return status
    }
    return status
  }, liveOptions.publishableKey)
  expect(status).toBe(429)
  await popup(page); await submit(page, 'ABC234XYZ')
  await expect(dialog(page).getByText(/Session cooldown: try after/)).toBeVisible()
  await expect(dialog(page).getByRole('button', { name: 'Send to Live', exact: true })).toHaveCount(0)
  await expect(dialog(page).getByRole('textbox', { name: 'Live session code', exact: true })).toHaveCount(0)
  await close(page); await page.getByRole('link', { name: 'Settings', exact: true }).click(); await page.goBack(); await popup(page)
  await expect(dialog(page).getByText(/Session cooldown: try after/)).toBeVisible()
})
