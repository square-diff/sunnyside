import { expect, test, type Page } from '@playwright/test'

const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
const saved = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('sunnyside:last') ?? 'null'))

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('./')
  await expect(page.locator('.answer h2')).toContainText(/Sun on the floor/, { timeout: 20_000 })
})

test('tapping the floor asks about that spot', async ({ page }) => {
  await tab(page, 'Plants')
  await expect(page.locator('.answer h2')).toContainText('brightest spot')
  await page.mouse.click(880, 380)
  await expect(page.locator('.answer h2')).toContainText('here')
})

test('dragging the desk moves it and the numbers follow', async ({ page }) => {
  await tab(page, 'Desk')
  await page.waitForTimeout(800)
  const before = await page.locator('.answer h2').textContent()
  await page.mouse.move(805, 268)
  await page.mouse.down()
  await page.mouse.move(850, 330, { steps: 6 })
  await page.mouse.move(900, 400, { steps: 6 })
  await page.mouse.up()
  await expect.poll(async () => (await saved(page))?.desk.z ?? -9).toBeGreaterThan(-0.5)
  await expect(page.locator('.answer h2')).not.toHaveText(before!)
})

test('dragging empty space turns the view and changes nothing in the room', async ({ page }) => {
  await tab(page, 'Your room')
  await page.mouse.move(1250, 560)
  await page.mouse.down()
  await page.mouse.move(1000, 540, { steps: 8 })
  await page.mouse.up()
  await page.waitForTimeout(1000)
  expect(await saved(page)).toBeNull()
})

test('without WebGL the answers still work', async ({ browser }) => {
  const page = await browser.newPage()
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.startsWith('webgl') ? null : (real as (...a: unknown[]) => unknown).call(this, kind, ...rest)
    } as typeof real
  })
  await page.goto('./')
  await expect(page.locator('.answer h2')).toContainText(/Sun on the floor/, { timeout: 20_000 })
  await expect(page.getByText('the answers still work')).toBeVisible()
  await page.close()
})
