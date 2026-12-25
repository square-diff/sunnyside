import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const place = (page: Page) => page.locator('header p')
const said = (page: Page) => page.locator('.step').first().getByRole('status')
async function open(page: Page, url = './') {
  await page.goto(url)
  await page.getByRole('navigation').getByRole('button', { name: 'Your room', exact: true }).click()
  return page.getByLabel('City or town')
}

test('the search also works on the dev server', async ({ page }) => {
  const box = await open(page, 'http://localhost:4184/')
  await box.fill('Paris, France')
  await expect(page.locator('.found button').first()).toHaveText(/Paris\s*France/)
})

test('search by keyboard alone', async ({ page }) => {
  const box = await open(page), rows = page.locator('.found button')
  await box.fill('springfield')
  await expect(rows).toHaveCount(6)
  expect(new Set(await rows.allTextContents()).size).toBe(6)
  await box.press('ArrowDown')
  await expect(rows.nth(0)).toBeFocused()
  await page.keyboard.press('ArrowUp')
  await expect(box).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await expect(rows.nth(1)).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(box).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(place(page)).toContainText('Springfield')
  await expect(said(page)).toBeFocused()
  // Enter in the box takes the first result, even before the list has appeared.
  await box.fill('osaka')
  await box.press('Enter')
  await expect(place(page)).toContainText('Osaka')
  await expect(box).toBeFocused()
})

test('says so when nothing matches, and when the list cannot load', async ({ page }) => {
  let down = true
  await page.route(/cities/, (r) => (down ? r.abort() : r.continue()))
  const box = await open(page)
  await box.fill('paris')
  await expect(said(page)).toContainText('did not load')
  down = false
  await box.fill('barcalona')
  await expect(said(page)).toContainText('No place called “barcalona”')
  expect((await new AxeBuilder({ page }).include('.step').analyze()).violations).toEqual([])
  await box.fill('barcelona')
  await expect(page.locator('.found button').first()).toContainText('Spain')
  await expect(said(page)).not.toContainText('No place')
})

test('a refused location is explained in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await open(page)
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(said(page)).toContainText('Type a place instead')
  await expect(said(page)).toBeInViewport({ ratio: 1 })
  const [text, panel] = await Promise.all([said(page).boundingBox(), page.locator('.answer').boundingBox()])
  expect(text!.y + text!.height).toBeLessThan(panel!.y + panel!.height - 36)
})

test('the clock comes from the place, not from the device', async ({ browser }) => {
  const context = await browser.newContext({ geolocation: { latitude: 34.1642, longitude: 77.5848 }, permissions: ['geolocation'], timezoneId: 'America/New_York' })
  const page = await context.newPage()
  await open(page, 'http://localhost:4183/')
  await page.getByRole('button', { name: 'Use my location' }).click()
  await expect(place(page)).toContainText('near Leh')
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('sunnyside:last') ?? 'null')?.place.tz)).toBe('Asia/Kolkata')
  await context.close()
})
