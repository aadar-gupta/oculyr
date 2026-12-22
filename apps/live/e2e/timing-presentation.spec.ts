import AxeBuilder from '@axe-core/playwright'
import {
  capture, expect, noOverflow, openAdvanced, openTiming, railAction, setExact, test,
} from './fixtures.js'

test('BPM uses a separate unit, centered readout, bounded scale and explicit confirmation', async ({ page }, info) => {
  await openTiming(page)
  const value = page.getByRole('heading', { name: '120 BPM', exact: true })
  await expect(value).toHaveText('120')
  await expect(page.getByRole('heading', { name: 'TEMPO', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(value).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('timing-readout').getByText('BPM', { exact: true })).toBeVisible()
  const scale = page.getByTestId('timing-scale')
  await expect(scale).toBeInViewport({ ratio: 1 })
  await expect(scale.locator('[data-current="true"]')).toHaveAttribute('data-value', '120')
  await expect(page.getByText('1 BPM', { exact: true })).toBeVisible()
  await expect(page.getByText('300 BPM', { exact: true })).toBeVisible()
  await expect(page.getByRole('slider', { name: 'BPM dial' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Confirm BPM', exact: true })).toBeInViewport()
  await noOverflow(page)
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([])
  await capture(page, info.outputPath('tempo-reference.png'))
  await page.keyboard.press('ArrowRight')
  await expect(scale.locator('[data-current="true"]')).toHaveAttribute('data-value', '121')
  await expect(page).toHaveURL(/\/timing$/)
})

test('duration uses compact units while retaining exact decimal presets', async ({ page }, info) => {
  await openTiming(page, 'time')
  await setExact(page, '5')
  await expect(page.getByRole('heading', { name: '5 seconds', exact: true })).toHaveText('5s')
  await expect.poll(async () => {
    const content = await page.getByTestId('timing-presentation').boundingBox()
    const viewport = await page.getByRole('region', { name: 'Timing controls', exact: true }).boundingBox()
    return content !== null && viewport !== null && content.height >= viewport.height - 0.5
  }).toBe(true)
  await expect(page.getByText('1 SEC', { exact: true })).toBeVisible()
  await expect(page.getByText('10 MIN', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'CUE DURATION', exact: true })).toBeInViewport({ ratio: 1 })
  await expect(page.getByTestId('timing-scale')).toBeInViewport({ ratio: 1 })
  await noOverflow(page)
  await capture(page, info.outputPath('duration-reference.png'))
  await setExact(page, '1.2345')
  await expect(page.getByRole('heading', { name: '1.235 seconds', exact: true })).toHaveText('1.235s')
  await expect(page.getByTestId('timing-scale').locator('[data-current="true"]'))
    .toHaveAttribute('data-value', '1234.5')
  await expect(page.getByTestId('timing-scale').locator('[data-offset="-1"]')).toHaveAttribute('data-value', '1000')
  await expect(page.getByTestId('timing-scale').locator('[data-offset="1"]')).toHaveAttribute('data-value', '2000')
  await openAdvanced(page)
  await expect(page.getByRole('textbox', { name: 'Exact seconds', exact: true })).toHaveValue('1.2345')
})

test('scale stops at BPM boundaries instead of implying out-of-range values', async ({ page }) => {
  await openTiming(page)
  for (const edge of [1, 300]) {
    await setExact(page, String(edge))
    const scale = page.getByTestId('timing-scale')
    await expect(scale.locator('[data-current="true"]')).toHaveAttribute('data-value', String(edge))
    const stops = await scale.locator('[data-value]').evaluateAll(elements =>
      elements.map(element => Number(element.getAttribute('data-value'))))
    expect(stops.every(value => value >= 1 && value <= 300)).toBe(true)
    await page.getByRole('slider').press(edge === 1 ? 'ArrowLeft' : 'ArrowRight')
    await expect(page.getByRole('heading', { name: `${edge} BPM`, exact: true })).toHaveText(String(edge))
    await noOverflow(page)
  }
})

test('tap dots count accepted input, confirm after four taps and reset without fake progress', async ({ page }, info) => {
  await page.clock.install()
  await openTiming(page, 'bpm', true)
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000))
  const markers = page.getByTestId('tap-history').locator('[data-accepted="true"]')
  const confirm = page.getByRole('button', { name: 'Confirm', exact: true })
  await expect(markers).toHaveCount(0)
  await expect(confirm).toBeDisabled()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await expect(markers).toHaveCount(1)
  await expect(page.getByText('1 tap measured', { exact: true })).toBeVisible()
  for (let count = 2; count <= 5; count++) {
    await page.clock.runFor(625)
    await page.keyboard.press('Enter')
    await expect(markers).toHaveCount(count)
    if (count < 4) await expect(confirm).toBeDisabled()
    else await expect(confirm).toBeEnabled()
  }
  await expect(page.getByRole('heading', { name: '96 BPM', exact: true })).toHaveText('96')
  await expect(page.getByText('5 taps measured', { exact: true })).toBeVisible()
  await expect(page.getByTestId('tap-stability')).toHaveText('stable')
  await noOverflow(page)
  await capture(page, info.outputPath('tap-reference.png'))
  for (let count = 6; count <= 10; count++) {
    await page.clock.runFor(625)
    await page.keyboard.press('Enter')
  }
  await expect(markers).toHaveCount(8)
  await expect(page.getByText('10 taps measured', { exact: true })).toBeVisible()
  await railAction(page, 'Reset')
  await expect(markers).toHaveCount(0)
  await expect(page.getByText('0 taps measured', { exact: true })).toBeVisible()
  await expect(confirm).toBeDisabled()
})
