import { randomBytes } from 'node:crypto'
import { end, expect, home, options, performanceAction, privateStateEmpty, receive, selectMode, start, test, timingAction, timingField, tools } from './fixtures.js'

const consumes = '**/functions/v1/connect/handoffs/*/consume'
const polls = '**/functions/v1/connect/handoffs/*/poll'

test('nested saved folders and long cues stay read-only and memory-only through independent offline playback', async ({ page, context, owner }) => {
  const folders: { id: string; name: string }[] = []
  for (let index = 0; index < 7; index++) folders.push(await owner.folder(folders.at(-1)?.id ?? null))
  const long = 'Private long saved line 界😀 with preserved spaces. '.repeat(5)
  const script = await owner.save('speech', 3, long, folders.at(-1)!.id)
  const rootText = await owner.save('speech', 3)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
  await owner.connectGlasses(await page.getByTestId('glasses-code').innerText())
  await expect(page.getByRole('region', { name: 'Saved library', exact: true })).toBeVisible()
  for (const folder of folders) {
    await page.getByRole('button', { name: folder.name + ' Folder', exact: true }).click()
    await expect.poll(() => new URL(page.url()).pathname === `/folders/${folder.id}`).toBe(true)
    await expect(page.getByRole('button', { name: rootText.title + ' Speech', exact: true })).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: script.title + ' Speech', exact: true })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: script.title + ' Speech', exact: true })).toBeVisible()
  await page.getByRole('button', { name: script.title + ' Speech', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname === `/scripts/${script.id}`).toBe(true)
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', 'Manual')
  await tools(page, 'Settings')
  await page.getByRole('button', { name: /^Layout\b/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true }).press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).press('Enter')
  await page.goBack(); await selectMode(page, 'Manual')
  expect(await page.getByTestId('current-cue').textContent() === long).toBe(true)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.waitForLoadState('networkidle'); await context.setOffline(true)
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  await expect(page.getByTestId('current-cue')).toHaveText('Pause')
  const preview = Array.from(long).slice(0, 80).join('') + '…'
  expect(await page.getByTestId('previous-cue').getByText(preview, { exact: true }).isVisible()).toBe(true)
  expect(await page.evaluate(value => Object.values(localStorage).some(item => item.includes(value)), long)).toBe(false)
  await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowLeft')
  expect(await page.getByTestId('current-cue').textContent() === long).toBe(true)
  await context.setOffline(false)
  await home(page)
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await expect.poll(() => new URL(page.url()).pathname === '/').toBe(true)
  await expect(page.getByRole('button', { name: rootText.title + ' Speech', exact: true })).toBeVisible()
})

test('an unavailable saved-folder deep link requires explicit root recovery instead of showing unrelated texts', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
  await owner.connectGlasses(await page.getByTestId('glasses-code').innerText())
  await expect(page.getByRole('button', { name: script.title + ' Speech', exact: true })).toBeVisible()
  await page.goto('/folders/00000000-0000-4000-8000-000000000099')
  await expect(page.getByRole('alert')).toContainText('no longer available')
  await expect(page.getByRole('button', { name: script.title + ' Speech', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Library root', exact: true }).click()
  await expect(page.getByRole('button', { name: script.title + ' Speech', exact: true })).toBeVisible()
})

test('account-linked glasses remember only authority, reload saved library and clear it after revocation', async ({ page, owner }) => {
  const script = await owner.save('speech', 1201)
  await page.goto('/')
  await page.getByRole('button', { name: 'Connect glasses', exact: true }).click()
  await expect(page.getByText('In Studio, click Connect glasses, enter this code and then approve account access.', { exact: true })).toBeVisible()
  await expect(page.getByText(/coming|Phase 2/)).toHaveCount(0)
  const code = await page.getByTestId('glasses-code').innerText()
  const connection = await owner.connectGlasses(code)
  const library = page.getByRole('region', { name: 'Saved library', exact: true })
  await expect(library).toBeVisible()
  const text = page.getByRole('button', { name: script.title + ' Speech', exact: true })
  // Locate private identity only in memory; all diagnostics remain metadata-only.
  await expect(library.getByText(script.title, { exact: true })).toBeVisible()
  const safe = await page.evaluate(({ title, cue }) => {
    if (sessionStorage.length || localStorage.length !== 1) return false
    const [key, raw] = Object.entries(localStorage)[0]!
    const value = JSON.parse(raw) as Record<string, unknown>
    return key === 'oculyr.live.glasses.v1:http://127.0.0.1:55321'
      && Object.keys(value).sort().join(',') === 'credential,deviceId,ownerId,version'
      && !raw.includes(title) && !raw.includes(cue)
  }, { title: script.title, cue: script.cues[0]!.text })
  expect(safe).toBe(true)
  await page.reload()
  await expect(library.getByText(script.title, { exact: true })).toBeVisible()
  await text.click()
  await expect.poll(() => new URL(page.url()).pathname === `/scripts/${script.id}`).toBe(true)
  await selectMode(page, 'Manual')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[0]!.text).toBe(true)
  await home(page)
  await expect(library).toBeVisible()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await owner.revokeGlasses(connection)
  await page.getByRole('button', { name: 'Refresh library', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Connect glasses', exact: true })).toBeVisible()
  expect(await page.evaluate(() => localStorage.length)).toBe(0)
  await expect(library).toHaveCount(0)
})

test('complete saved snapshot preserves blanks fractional and inactive timing without playback networking', async ({ page, context, owner }) => {
  test.setTimeout(180_000)
  const script = await owner.save()
  let complete = false; let calls = 0
  await page.route(consumes, async route => {
    calls++
    const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
    const data = await response.json() as {
      script: { title: string; bpm: number; beats_per_cue: number; time_duration_ms: number }
      cues: { text: string; beat_override: number | null; duration_override_ms: number | null }[]
    }
    complete = data.script.title === script.title && data.cues.length === 1201 && data.cues[1]?.text === ''
      && data.cues[2]?.beat_override === 0.25 && Number(data.cues[2]?.duration_override_ms) === 2345.67
      && Number(data.script.bpm) === 93 && Number(data.script.beats_per_cue) === 0.5
      && Number(data.script.time_duration_ms) === 1234.5
    await route.fulfill({ response }); await response.dispose()
  })
  await page.goto('/receive')
  await receive(page, owner, script, () => owner.mutate(script))
  expect(complete).toBe(true); expect(calls).toBe(1)
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', 'Manual')
  await selectMode(page, 'Manual')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[0]!.text).toBe(true)
  await privateStateEmpty(page, script); await page.waitForLoadState('networkidle')
  let network = 0; let apiNetwork = 0
  page.on('request', request => {
    network++
    if (new URL(request.url()).pathname.startsWith('/functions/v1/')) apiNetwork++
  })
  await context.setOffline(true)
  const reader = page.locator('.live-action-dock [data-oculyr-primary]')
  await reader.press('ArrowRight'); await expect(page.getByTestId('current-cue')).toHaveText('Pause')
  await reader.press('ArrowRight')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[2]!.text).toBe(true)
  await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter'); await (await performanceAction(page, 'Use Time')).click(); await selectMode(page, 'Time')
  await expect(page.getByRole('heading', { name: '1.235 seconds', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Options', exact: true }).click()
  await (await timingAction(page, 'Advanced')).click()
  await page.getByRole('button', { name: /^Exact / }).press('Enter')
  await expect(page.getByRole('textbox', { name: 'Exact seconds', exact: true })).toHaveValue('1.2345')
  await expect(page.getByRole('button', { name: 'Save default', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Apply options', exact: true }).click(); await page.getByRole('slider').press('Enter')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[2]!.text).toBe(true)
  await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
  await (await performanceAction(page, 'Use Manual')).click(); await selectMode(page, 'Manual')
  const beforeCues = network
  for (let index = 2; index < 1200; index++) await page.locator('.live-action-dock [data-oculyr-primary]').press('ArrowRight')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[1200]!.text).toBe(true)
  expect(network).toBe(beforeCues); expect(apiNetwork).toBe(0)
  await end(page)
  expect(await page.locator('body').innerText().then(value => value.includes(script.title))).toBe(false)
  await privateStateEmpty(page, script)
})

test('over-limit saved text is consumed once but never installed or automatically replayed', async ({ page, owner }) => {
  const script = await owner.save('speech', 3, '界'.repeat(81))
  let calls = 0
  page.on('request', request => { if (/\/handoffs\/[^/]+\/consume$/.test(request.url())) calls++ })
  await page.goto('/receive'); const code = await start(page); await owner.send(script, code)
  await expect(page.getByRole('alert')).toContainText('80 characters')
  expect(calls).toBe(1); await page.waitForTimeout(500); expect(calls).toBe(1)
  await expect(page.getByTestId('session-code')).toHaveCount(0)
  await expect(page.getByTestId('current-cue')).toHaveCount(0); await privateStateEmpty(page, script)
})

test('hidden playback pauses with complete text retained and never resumes automatically', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  await page.goto('/receive'); await receive(page, owner, script); await selectMode(page, 'Time')
  await page.getByRole('slider').press('Enter')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByRole('status')).toHaveText('Paused')
  const cue = await page.getByTestId('current-cue').innerText()
  await page.waitForTimeout(1500)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.getByRole('status')).toHaveText('Paused')
  expect(await page.getByTestId('current-cue').innerText() === cue).toBe(true)
  await home(page); await privateStateEmpty(page, script)
})

test('short code cannot authorize receipt and the actual receiver proof cannot replay after consume', async ({ page, owner }) => {
  const script = await owner.save('song', 4)
  let replay: (() => Promise<boolean>) | null = null
  await page.route(consumes, async route => {
    const url = route.request().url(); const body = route.request().postData()
    replay = async () => {
      const response = await fetch(url, { method: 'POST',
        headers: { apikey: options.publishableKey, 'content-type': 'application/json' }, body })
      const denied = response.status === 404
      await response.body?.cancel(); return denied
    }
    await route.continue()
  })
  await page.goto('/receive'); const code = await start(page); const candidate = await owner.lookup(code)
  const wrong = randomBytes(32).toString('base64url')
  const denied = await fetch(`${options.projectUrl}/functions/v1/connect/handoffs/${candidate.id}/consume`, {
    method: 'POST', headers: { apikey: options.publishableKey, 'content-type': 'application/json' },
    body: JSON.stringify({ proof: wrong }),
  })
  expect(denied.status === 404).toBe(true); await denied.body?.cancel()
  await owner.send(script, code)
  await expect.poll(() => new URL(page.url()).pathname === `/scripts/${script.id}`).toBe(true)
  expect(replay !== null && await (replay as () => Promise<boolean>)()).toBe(true)
  await selectMode(page, 'BPM'); await page.getByRole('button', { name: 'Set BPM', exact: true }).click()
  await expect(page.getByRole('heading', { name: '93 BPM', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Options', exact: true }).click(); await (await timingAction(page, 'Advanced')).click()
  await page.getByRole('button', { name: /^Exact / }).press('Enter')
  await expect(await timingField(page, 'Beats per cue')).toHaveValue('0.5')
  await home(page); await page.goto(`/scripts/${script.id}/perform`)
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await page.reload(); await expect(page.getByTestId('current-cue')).toHaveCount(0)
})

for (const terminal of ['cancelled', 'expired'] as const) {
  test(`a ${terminal} pending handoff cannot install text or automatically retry`, async ({ page, owner }) => {
    const script = await owner.save('speech', 3)
    let starts = 0; let consumes = 0
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/connect/handoffs')) starts++
      if (/\/handoffs\/[^/]+\/consume$/.test(request.url())) consumes++
    })
    let release = () => {}; const held = new Promise<void>(resolve => { release = resolve })
    await page.route(polls, async route => { await held; await route.continue().catch(() => {}) })
    try {
      await page.goto('/receive'); const code = await start(page); const receipt = await owner.send(script, code)
      if (terminal === 'cancelled') await owner.cancel(receipt.id)
      else await owner.expire(receipt.id)
      release()
      // Traffic cleanup clears expired proof authority too, so its 404 cannot
      // distinguish expiry from cancellation. Both end the pending session.
      await expect(page.getByRole('status')).toHaveText('Session ended.')
      await expect(page.getByRole('alert')).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Start session', exact: true })).toBeEnabled()
      await expect(page.getByRole('button', { name: 'End session', exact: true })).toHaveCount(0)
      await expect(page.getByTestId('session-code')).toHaveCount(0)
      await expect(page.getByTestId('current-cue')).toHaveCount(0); await privateStateEmpty(page, script)
      const before = starts
      await page.waitForTimeout(500)
      expect(starts).toBe(before); expect(consumes).toBe(0)
    } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
  })
}

test('Studio cancellation wins an in-flight consume and Live starts clean only on explicit activation', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  let release = () => {}; let arrived = () => {}; let calls = 0
  const held = new Promise<void>(resolve => { release = resolve })
  const entered = new Promise<void>(resolve => { arrived = resolve })
  await page.route(consumes, async route => {
    calls++; arrived(); await held
    await route.continue().catch(() => {})
  })
  try {
    await page.goto('/receive'); const code = await start(page)
    const receipt = await owner.send(script, code); await entered
    await owner.cancel(receipt.id); release()
    await expect(page.getByRole('status')).toHaveText('Session ended.')
    await expect(page.getByRole('alert')).toHaveCount(0)
    await expect(page.getByTestId('session-code')).toHaveCount(0)
    await expect(page.getByTestId('current-cue')).toHaveCount(0)
    await page.waitForTimeout(500); expect(calls).toBe(1)
    await privateStateEmpty(page, script)
    const fresh = await start(page)
    expect(fresh === code).toBe(false)
    await expect(page.getByRole('status')).toHaveCount(0)
    await page.getByRole('button', { name: 'End session', exact: true }).click()
    await expect(page.getByTestId('session-code')).toHaveCount(0)
  } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
})

test('lost successful consume response is never replayed or installed', async ({ page, owner }) => {
  const script = await owner.save('speech', 3); let calls = 0
  await page.route(consumes, async route => {
    calls++; const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
    await response.dispose(); await route.abort('failed')
  })
  await page.goto('/receive'); const code = await start(page); await owner.send(script, code)
  await expect(page.getByRole('alert')).toBeVisible()
  await page.waitForTimeout(500); expect(calls).toBe(1)
  await expect(page.getByTestId('current-cue')).toHaveCount(0); await privateStateEmpty(page, script)
})

for (const leave of ['end', 'help', 'route', 'hidden'] as const) {
  test(`an interrupted consume rejects late private text after ${leave}`, async ({ page, owner }) => {
    const script = await owner.save('speech', 3)
    let release = () => {}; let arrived = () => {}
    const held = new Promise<void>(resolve => { release = resolve })
    const entered = new Promise<void>(resolve => { arrived = resolve })
    let calls = 0
    await page.route(consumes, async route => {
      calls++
      const response = await route.fetch({ maxRedirects: 0, maxRetries: 0 })
      arrived(); await held
      await route.fulfill({ response }).catch(() => {}); await response.dispose()
    })
    try {
      await page.goto('/receive'); const code = await start(page); await owner.send(script, code); await entered
      if (leave === 'end') await page.getByRole('button', { name: 'End session', exact: true }).click()
      if (leave === 'help') await tools(page, 'Help')
      if (leave === 'route') await home(page)
      if (leave === 'hidden') await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      release(); await page.unrouteAll({ behavior: 'wait' }); await page.waitForTimeout(300)
      expect(calls).toBe(1); await expect(page.getByTestId('current-cue')).toHaveCount(0)
      expect(new URL(page.url()).pathname.includes(script.id)).toBe(false)
      await privateStateEmpty(page, script)
    } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
  })
}

test('Live display ownership survives incoming Studio display while Home ends the session', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  await page.goto('/receive'); await tools(page, 'Settings')
  await page.getByRole('button', { name: /^Layout / }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Next', exact: true }).press('Enter')
  await page.getByRole('dialog').getByRole('button', { name: 'Done', exact: true }).press('Enter')
  const before = await page.getByRole('region', { name: 'Display preferences' }).innerText()
  await home(page); await receive(page, owner, script)
  await tools(page, 'Settings')
  expect(await page.getByRole('region', { name: 'Display preferences' }).innerText() === before).toBe(true)
  await page.goBack(); await selectMode(page, 'Manual')
  await tools(page, 'Settings'); await page.goBack()
  await expect(page.getByRole('status')).toHaveText('Paused')
  await home(page); await privateStateEmpty(page, script); await page.goBack()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
})

test('waiting pauses while hidden and receives an attached text only after returning visible', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  await page.goto('/receive'); const code = await start(page)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  let reads = 0
  page.on('request', request => { if (/\/handoffs\/[^/]+\/(?:poll|consume)$/.test(request.url())) reads++ })
  await owner.send(script, code); await page.waitForTimeout(2300)
  expect(reads).toBe(0); await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(() => new URL(page.url()).pathname === `/scripts/${script.id}`).toBe(true)
  await privateStateEmpty(page, script)
})

test('waiting help and Settings retain the code but never create a second handoff', async ({ page }) => {
  let creations = 0
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/connect/handoffs')) creations++ })
  await page.goto('/receive'); const code = await start(page); const before = creations
  await tools(page, 'Help')
  await page.getByRole('button', { name: 'Close help', exact: true }).click()
  expect((await page.getByTestId('session-code').innerText()).replaceAll(' ', '') === code).toBe(true)
  await tools(page, 'Settings'); await page.goBack()
  expect((await page.getByTestId('session-code').innerText()).replaceAll(' ', '') === code).toBe(true)
  expect(creations).toBe(before)
  await page.getByRole('button', { name: 'End session', exact: true }).click()
  await expect(page.getByTestId('session-code')).toHaveCount(0)
})
