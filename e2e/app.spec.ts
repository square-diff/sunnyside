import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'

const readout = (page: Page) => page.locator('.thumb output')
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
async function open(page: Page, path = './') {
  await page.goto(path)
  await expect(page.locator('.answer h2')).toContainText(/Sun on the floor|No direct sun/, { timeout: 20_000 })
}
async function scrub(page: Page, x: number, y: number) {
  const band = page.getByRole('slider', { name: 'Date and time' })
  await band.scrollIntoViewIfNeeded()
  const b = (await band.boundingBox())!
  await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.5)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width * x, b.y + b.height * y, { steps: 4 })
  await page.mouse.up()
}

test('demo loads cleanly and stays on its own origin', async ({ page, baseURL }) => {
  const errors: string[] = [], away: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => { if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) away.push(r.url()) })
  await open(page)
  await expect(page.getByRole('heading', { name: 'Sunnyside' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Make it your place' })).toBeVisible()
  expect(errors).toEqual([])
  expect(away).toEqual([])
})

test('dragging the carpet changes the readout', async ({ page }) => {
  await open(page)
  await scrub(page, 0.2, 0.5)
  const before = await readout(page).textContent()
  await scrub(page, 0.7, 0.8)
  await expect(readout(page)).not.toHaveText(before!)
  await expect(readout(page)).toHaveText(/^\d{1,2} \w+, \d{1,2}:\d0$/)
})

test('search a city and pick it', async ({ page }) => {
  await open(page)
  await tab(page, 'Your room')
  await page.getByLabel('City or town').fill('Helsinki')
  await page.locator('.found button').first().click()
  await expect(page.locator('header p')).toContainText('Helsinki')
})

test('the four answers render', async ({ page }) => {
  await open(page)
  for (const [name, words] of [['Plants', /would|Too dim/], ['Desk', /eyes/], ['Heat', /kWh|rooms|windows/], ['Sun', /Sun on the floor|No direct sun/]] as const) {
    await tab(page, name)
    await expect(page.locator('.answer h2')).toContainText(words)
  }
})

test('desk advice moves the desk', async ({ page }) => {
  await open(page)
  await tab(page, 'Desk')
  const find = page.getByRole('button', { name: 'Find the best spot' })
  await expect(find).toBeEnabled({ timeout: 30_000 })
  const dial = page.getByRole('slider', { name: 'Which way you look' })
  const before = await dial.getAttribute('aria-valuenow'), eyes = await page.locator('.answer h2').textContent()
  await find.click()
  await expect(async () => {
    expect((await dial.getAttribute('aria-valuenow')) !== before || (await page.locator('.answer h2').textContent()) !== eyes).toBe(true)
  }).toPass({ timeout: 20_000 })
})

test('link round trip opens the same room', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page)
  await tab(page, 'Your room')
  await page.getByRole('button', { name: /^Size/ }).click()
  await page.getByLabel(/^Width/).fill('7.3')
  await page.getByRole('button', { name: /^Share/ }).click()
  await page.getByLabel('Name').fill('Attic test')
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.locator('.note')).toHaveText('Link copied.')
  const link = await page.evaluate(() => navigator.clipboard.readText())
  const fresh = await context.newPage()
  await fresh.goto(link)
  await expect(fresh.locator('header p')).toContainText('Attic test')
  await tab(fresh, 'Your room')
  await expect(fresh.getByRole('button', { name: /^Size/ })).toContainText('7.3')
  expect(new URL(fresh.url()).hash).toBe('')
})

test('no serious accessibility problems by day or at night', async ({ page }) => {
  await open(page)
  for (const y of [0.5, 0.01]) {
    await scrub(page, 0.45, y)
    await page.waitForTimeout(900)
    for (const name of ['Sun', 'Your room']) {
      await tab(page, name)
      await page.waitForTimeout(500)
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
    }
  }
})

test('phone has no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  for (const name of ['Your room', 'Plants']) {
    await tab(page, name)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  }
})

test('opening a link keeps your own room in the saved list', async ({ page }) => {
  await open(page)
  await tab(page, 'Your room')
  await page.getByRole('button', { name: /^Share/ }).click()
  await page.getByLabel('Name').fill('My own room')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('sunnyside:last') ?? '')).toContain('My own room')
  const other = await page.evaluate(() => JSON.parse(localStorage.getItem('sunnyside:last')!))
  const { toLink } = await import('../src/share.ts')
  await page.goto('./' + toLink({ ...other, name: 'From a friend' }))
  await page.reload()
  await page.goto('./' + toLink({ ...other, name: 'From a friend' }))
  await expect(page.locator('header p')).toContainText('From a friend')
  await tab(page, 'Sun')
  await page.getByRole('button', { name: 'Compare places' }).click()
  await expect(page.getByRole('dialog').getByText('My own room')).toHaveCount(1)
})
