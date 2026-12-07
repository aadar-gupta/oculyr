import { OfferClaimClient } from '@oculyr/api-client'
import { cameraCounts, cameraFixture, end, expect, home, options, paste, privateStateEmpty, receive, releaseCamera, selectMode, test } from './fixtures.js'

const claims = '**/functions/v1/connect/offers/*/claim'

test('complete immutable snapshot preserves blanks fractional and inactive timing without playback networking', async ({ page, context, owner }) => {
  test.setTimeout(180_000)
  const script = await owner.save()
  const offer = await owner.issue(script)
  await owner.mutate(script)
  let complete = false
  let calls = 0
  await page.route(claims, async route => {
    calls++
    const response = await route.fetch()
    const data = await response.json() as {
      script: { title: string; bpm: number; beats_per_cue: number; time_duration_ms: number }
      cues: { text: string; beat_override: number | null; duration_override_ms: number | null }[]
    }
    complete = data.script.title === script.title && data.cues.length === 1201 && data.cues[1]?.text === ''
      && data.cues[2]?.beat_override === 0.25 && Number(data.cues[2]?.duration_override_ms) === 2345.67
      && Number(data.script.bpm) === 93 && Number(data.script.beats_per_cue) === 0.5
      && Number(data.script.time_duration_ms) === 1234.5
    await route.fulfill({ response })
    await response.dispose()
  })
  await page.goto('/')
  await receive(page, offer, script)
  expect(complete).toBe(true)
  expect(calls).toBe(1)
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', 'Manual')
  await selectMode(page, 'Manual')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[0]!.text).toBe(true)
  await privateStateEmpty(page, script)
  await page.waitForLoadState('networkidle')
  let network = 0
  let apiNetwork = 0
  page.on('request', request => {
    network++
    if (new URL(request.url()).pathname.startsWith('/functions/v1/')) apiNetwork++
  })
  await context.setOffline(true)
  const reader = page.getByRole('region', { name: 'Performance cues' })
  await reader.press('ArrowRight')
  await expect(page.getByTestId('current-cue')).toHaveText('Pause')
  await reader.press('ArrowRight')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[2]!.text).toBe(true)
  // Change mode at the current cue, preserving session-local timing and data.
  await reader.press('Enter')
  await page.getByRole('button', { name: 'Use Time', exact: true }).click()
  await selectMode(page, 'Time')
  await expect(page.getByRole('heading', { name: '1.235 seconds', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Options', exact: true }).click()
  await page.getByRole('button', { name: 'Advanced', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Exact seconds', exact: true })).toHaveValue('1.2345')
  await expect(page.getByRole('button', { name: 'Save default', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Apply options', exact: true }).click()
  await page.getByRole('slider').press('Enter')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[2]!.text).toBe(true)
  await home(page)
  await expect(page.getByRole('main', { name: 'Session ready', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open text', exact: true }).click()
  await selectMode(page, 'Manual')
  // Reach the last cue from the complete in-memory download, not a paginated
  // library or per-cue request. Each key is one manual action.
  const beforeCues = network
  for (let index = 2; index < 1200; index++) await page.getByRole('region', { name: 'Performance cues' }).press('ArrowRight')
  expect(await page.getByTestId('current-cue').innerText() === script.cues[1200]!.text).toBe(true)
  expect(network).toBe(beforeCues)
  expect(apiNetwork).toBe(0)
  await end(page)
  expect(await page.locator('body').innerText().then(value => value.includes(script.title))).toBe(false)
  await privateStateEmpty(page, script)
})

test('hidden ready playback pauses with complete text retained and never resumes automatically', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  const offer = await owner.issue(script)
  await page.goto('/')
  await receive(page, offer, script)
  await selectMode(page, 'Time')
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
  await home(page)
  await expect(page.getByRole('main', { name: 'Session ready', exact: true })).toBeVisible()
  await end(page)
})

test('single issued capability is claimed once and competing receivers cannot replay', async ({ page, owner }) => {
  const script = await owner.save('song', 4)
  const offer = await owner.issue(script)
  const payload = offer.qrPayload!
  await page.goto('/')
  await receive(page, offer, script)
  const other = new OfferClaimClient(options)
  try { expect(await other.claim(payload).then(session => { session.end(); return false }, () => true)).toBe(true) }
  finally { other.close() }
  await expect(page.getByRole('main').locator('[data-oculyr-primary]')).toHaveAttribute('data-sync-mode', 'BPM')
  await selectMode(page, 'BPM')
  await page.getByRole('button', { name: 'Set BPM', exact: true }).click()
  await expect(page.getByRole('heading', { name: '93 BPM', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Options', exact: true }).click()
  await page.getByRole('button', { name: 'Advanced', exact: true }).click()
  await expect(page.getByRole('textbox', { name: 'Beats per cue', exact: true })).toHaveValue('0.5')
  await home(page)
  await end(page)
  // End/reload/deep links must never resurrect the downloaded snapshot.
  await page.goto(`/scripts/${script.id}/perform`)
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
})

for (const terminal of ['cancelled', 'expired', 'competing'] as const) {
  test(`terminal ${terminal} offer cannot install a session or automatically retry`, async ({ page, owner }) => {
    const script = await owner.save('speech', 3)
    const offer = await owner.issue(script)
    const payload = offer.qrPayload!
    if (terminal === 'cancelled') await owner.cancel(offer)
    if (terminal === 'expired') await owner.expire(offer)
    if (terminal === 'competing') {
      const first = new OfferClaimClient(options)
      try { (await first.claim(payload)).end() } finally { first.close() }
    }
    let calls = 0
    page.on('request', request => { if (/\/connect\/offers\/[^/]+\/claim$/.test(request.url())) calls++ })
    await page.goto('/')
    await paste(page, payload)
    await expect.poll(() => calls).toBe(1)
    await expect(page.getByRole('textbox', { name: 'QR payload', exact: true })).toHaveValue('')
    await expect(page.getByRole('button', { name: 'Receive text', exact: true })).toBeDisabled()
    await page.waitForTimeout(500)
    expect(calls).toBe(1)
    await expect(page.getByTestId('current-cue')).toHaveCount(0)
    await privateStateEmpty(page, script)
  })
}

test('lost successful claim response is never replayed or installed', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  const offer = await owner.issue(script)
  const payload = offer.qrPayload!
  let calls = 0
  await page.route(claims, async route => {
    calls++
    const response = await route.fetch()
    await response.dispose()
    await route.abort('failed')
  })
  await page.goto('/')
  await paste(page, payload)
  await expect.poll(() => calls).toBe(1)
  await expect(page.getByRole('textbox', { name: 'QR payload', exact: true })).toHaveValue('')
  await page.waitForTimeout(500)
  expect(calls).toBe(1)
  await home(page)
  await expect(page.getByRole('button', { name: 'Open text', exact: true })).toHaveCount(0)
  const client = new OfferClaimClient(options)
  try { expect(await client.claim(payload).then(session => { session.end(); return false }, () => true)).toBe(true) }
  finally { client.close() }
})

for (const leave of ['end', 'help', 'route', 'hidden'] as const) {
  test(`pending claim clears input before network and rejects late result after ${leave}`, async ({ page, owner }) => {
    const script = await owner.save('speech', 3)
    const offer = await owner.issue(script)
    let release = () => {}
    let arrived = () => {}
    const held = new Promise<void>(resolve => { release = resolve })
    const entered = new Promise<void>(resolve => { arrived = resolve })
    let calls = 0
    await page.route(claims, async route => {
      calls++
      const response = await route.fetch()
      arrived()
      await held
      await route.fulfill({ response }).catch(() => {})
      await response.dispose()
    })
    try {
      await page.goto('/')
      await paste(page, offer.qrPayload!)
      await entered
      await expect(page.getByRole('textbox', { name: 'QR payload', exact: true })).toHaveValue('')
      if (leave === 'end') await page.getByRole('button', { name: 'End session', exact: true }).click()
      if (leave === 'help') await page.getByRole('button', { name: /Help/, exact: false }).click()
      if (leave === 'route') await home(page)
      if (leave === 'hidden') await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      release()
      await page.unrouteAll({ behavior: 'wait' })
      await page.waitForTimeout(300)
      expect(calls).toBe(1)
      await expect(page.getByTestId('current-cue')).toHaveCount(0)
      expect(new URL(page.url()).pathname.includes(script.id)).toBe(false)
      await privateStateEmpty(page, script)
    } finally { release(); await page.unrouteAll({ behavior: 'wait' }) }
  })
}

test('Live display ownership survives incoming Studio display and Home is not End', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  const offer = await owner.issue(script)
  await page.goto('/')
  await page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: /^Layout / }).click()
  const before = await page.getByRole('region', { name: 'Display preferences' }).innerText()
  await home(page)
  await receive(page, offer, script)
  await page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true }).click()
  expect(await page.getByRole('region', { name: 'Display preferences' }).innerText() === before).toBe(true)
  await home(page)
  await expect(page.getByRole('main', { name: 'Session ready', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Open text', exact: true }).click()
  await selectMode(page, 'Manual')
  await page.getByRole('banner').getByRole('button', { name: 'Settings', exact: true }).click()
  await page.goBack()
  await expect(page.getByRole('status')).toHaveText('Paused')
  await end(page)
  await privateStateEmpty(page, script)
  await page.goBack()
  await expect(page.getByTestId('current-cue')).toHaveCount(0)
  if (new URL(page.url()).origin === 'http://127.0.0.1:4177') await privateStateEmpty(page, script)
  else expect(page.url()).toBe('about:blank')
})

test('native browser camera fixture stops tracks on hide and never requests permission automatically', async ({ page }) => {
  await cameraFixture(page)
  await page.goto('/')
  const counts = () => cameraCounts(page)
  expect((await counts()).starts).toBe(0)
  await page.getByRole('button', { name: 'Start camera', exact: true }).click()
  await expect.poll(async () => (await counts()).starts).toBe(1)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect.poll(async () => (await counts()).stops).toBe(1)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  expect((await counts()).starts).toBe(1)
})

test('late browser camera permission stops tracks after leaving receive', async ({ page }) => {
  await cameraFixture(page, null, true)
  await page.goto('/')
  await page.getByRole('button', { name: 'Start camera', exact: true }).click()
  await expect.poll(async () => (await cameraCounts(page)).starts).toBe(1)
  await page.getByRole('button', { name: 'Paste QR', exact: true }).click()
  await releaseCamera(page)
  await expect.poll(async () => (await cameraCounts(page)).stops).toBe(1)
  expect((await cameraCounts(page)).detections).toBe(0)
})

test('synthetic native detector hands a real issued payload to one claim and stops tracks', async ({ page, owner }) => {
  const script = await owner.save('speech', 3)
  const offer = await owner.issue(script)
  await cameraFixture(page, offer.qrPayload!)
  let calls = 0
  page.on('request', request => { if (/\/connect\/offers\/[^/]+\/claim$/.test(request.url())) calls++ })
  await page.goto('/')
  await page.getByRole('button', { name: 'Start camera', exact: true }).click()
  await expect.poll(() => new URL(page.url()).pathname === `/scripts/${script.id}`).toBe(true)
  expect(calls).toBe(1)
  await expect.poll(async () => (await cameraCounts(page)).stops).toBe(1)
  await privateStateEmpty(page, script)
  await home(page)
  await end(page)
})
