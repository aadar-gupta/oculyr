import type { Page } from '@playwright/test'
import { adjustDial, capture, expect, headerAction, openTiming, pressButton, setExact, startManual, test } from './fixtures.js'

async function beginDrag(page: Page, ratio = 0.1, vertical = false) {
  const surface = page.getByTestId('timing-drag-surface')
  const box = await surface.boundingBox()
  expect(box).not.toBeNull()
  const x = box!.x + box!.width / 2
  const y = box!.y + box!.height / 2
  await surface.evaluate(element => {
    element.addEventListener('pointerdown', event => {
      element.setAttribute('data-test-pointer', String((event as PointerEvent).pointerId))
    }, { once: true })
  })
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + (vertical ? 0 : box!.width * ratio), y + (vertical ? box!.width * ratio : 0), { steps: 6 })
  return { surface, x, y, width: box!.width }
}

test('initial body opt-in enables relative drag but release never confirms playback', async ({ page }, info) => {
  await openTiming(page)
  expect(await page.locator('body').evaluate(element => getComputedStyle(element).touchAction)).toBe('none')
  const { surface } = await beginDrag(page)
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '150 BPM')
  expect(await surface.evaluate(element => element.hasPointerCapture(Number(element.getAttribute('data-test-pointer'))))).toBe(true)
  await page.mouse.up()
  await expect(page).toHaveURL(/\/timing$/)
  await expect(page.getByRole('button', { name: 'Continue', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Options', exact: true })).toBeVisible()
  expect(await surface.evaluate(element => element.hasPointerCapture(Number(element.getAttribute('data-test-pointer'))))).toBe(false)
  await capture(page, info.outputPath('drag-adjusted.png'))
  await pressButton(page, 'Continue')
  await expect(page).toHaveURL(/\/perform$/)
  await page.getByRole('button', { name: 'Performance menu', exact: true }).press('Enter')
  await page.getByRole('button', { name: 'Next performance actions page', exact: true }).click()
  await expect(page.getByRole('button', { name: /^Adjust BPM\b/ })).toContainText('150 BPM')
})

test('host tap or pinch confirms once through Enter without any preceding drag', async ({ page }) => {
  await openTiming(page)
  await page.getByRole('slider').press('Enter')
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('main').getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
})

test('a later host tap or pinch selects once after a completed pointer drag', async ({ page }) => {
  await openTiming(page)
  await beginDrag(page)
  await page.mouse.up()
  await expect(page).toHaveURL(/\/timing$/)
  await page.getByRole('slider').press('Enter')
  await expect(page).toHaveURL(/\/perform$/)
  await expect(page.getByRole('status')).toHaveText('Playing')
  await expect(page.getByRole('main').getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
})

test('vertical movement neither adjusts nor confirms, and directional/select fallback remains usable', async ({ page }) => {
  await openTiming(page)
  await beginDrag(page, 0.08, true)
  await page.mouse.up()
  await expect(page).toHaveURL(/\/timing$/)
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '120 BPM')
  await page.getByRole('slider').press('ArrowRight')
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '121 BPM')
  await adjustDial(page, -10)
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '111 BPM')
  await page.getByRole('slider').press('Enter')
  await expect(page).toHaveURL(/\/perform$/)
})

test('time drag intentionally selects standard stops without snapping custom values on pointer down', async ({ page }) => {
  await openTiming(page, 'time')
  await setExact(page, '1.2345')
  const { x, y, width } = await beginDrag(page, 0)
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '1.235 seconds')
  await page.mouse.move(x + width / 68, y, { steps: 3 })
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '2 seconds')
  await page.mouse.up()
  await expect(page).toHaveURL(/\/timing$/)
  await adjustDial(page, 10)
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '12 seconds')
})

test('drag clamps at both BPM endpoints without wrapping', async ({ page }) => {
  await openTiming(page)
  await beginDrag(page, 1)
  await page.mouse.up()
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '300 BPM')
  await beginDrag(page, -1)
  await page.mouse.up()
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '1 BPM')
  await expect(page).toHaveURL(/\/timing$/)
})

for (const cancellation of ['pointercancel', 'lostcapture', 'hidden'] as const) {
  test(`${cancellation} releases drag and stale movement cannot adjust or confirm`, async ({ page }) => {
    await openTiming(page)
    const { surface, x, y, width } = await beginDrag(page)
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '150 BPM')
    await surface.evaluate((element, cancellation) => {
      const pointerId = Number(element.getAttribute('data-test-pointer'))
      if (cancellation === 'pointercancel') {
        element.dispatchEvent(new PointerEvent('pointercancel', { pointerId, bubbles: true }))
      } else if (cancellation === 'lostcapture') {
        element.releasePointerCapture(pointerId)
      } else {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true })
        document.dispatchEvent(new Event('visibilitychange'))
      }
    }, cancellation)
    if (cancellation === 'hidden') {
      await page.evaluate(() => {
        delete (document as unknown as { hidden?: boolean }).hidden
        document.dispatchEvent(new Event('visibilitychange'))
      })
    }
    await expect.poll(() => surface.evaluate(element =>
      element.hasPointerCapture(Number(element.getAttribute('data-test-pointer'))))).toBe(false)
    await page.mouse.move(x + width * 0.2, y)
    await page.mouse.up()
    await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '150 BPM')
    await expect(page).toHaveURL(/\/timing$/)
    await page.getByRole('slider').press('Enter')
    await expect(page).toHaveURL(/\/perform$/)
  })
}

test('secondary pointers are ignored while a primary drag owns the timing control', async ({ page }) => {
  await openTiming(page)
  const { surface } = await beginDrag(page)
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '150 BPM')
  await surface.evaluate(element => {
    const pointerId = Number(element.getAttribute('data-test-pointer')) + 1
    for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
      element.dispatchEvent(new PointerEvent(type, {
        pointerId, isPrimary: false, button: 0, clientX: 0, clientY: 0, bubbles: true,
      }))
    }
  })
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '150 BPM')
  await page.mouse.up()
  await expect(page).toHaveURL(/\/timing$/)
})

test('route and phase changes cancel drag without persisting timing or hijacking Back', async ({ page }) => {
  await openTiming(page)
  await beginDrag(page)
  await headerAction(page, 'Home')
  await page.mouse.up()
  await expect(page).toHaveURL('/')
  await openTiming(page)
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '120 BPM')
  await beginDrag(page)
  await pressButton(page, 'Advanced')
  await page.mouse.up()
  await expect(page.getByRole('main', { name: 'Timing options, First Light' })).toBeVisible()
  await pressButton(page, 'Cancel')
  await expect(page.getByRole('slider')).toHaveAttribute('aria-valuetext', '150 BPM')
  await page.goBack()
  await expect(page.getByRole('button', { name: 'Set BPM', exact: true })).toBeFocused()
})

test('dragging outside the timing surface does not move manual cues', async ({ page }) => {
  await startManual(page)
  const cue = await page.getByTestId('current-cue').boundingBox()
  expect(cue).not.toBeNull()
  const x = cue!.x + cue!.width / 2
  const y = cue!.y + cue!.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + cue!.width / 5, y, { steps: 5 })
  await page.mouse.up()
  await expect(page.getByRole('main').getByLabel('Cue 1 of 5', { exact: true })).toBeVisible()
  await page.getByRole('region', { name: 'Performance cues' }).press('ArrowRight')
  await expect(page.getByRole('main').getByLabel('Cue 2 of 5', { exact: true })).toBeVisible()
})
