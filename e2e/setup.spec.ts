import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { toLink } from '../src/share.ts'
import { preset } from '../src/engine/presets.ts'
import type { Scene } from '../src/engine/types.ts'

const lisbon = { name: 'Lisbon', lat: 38.72, lon: -9.14, tz: 'Europe/Lisbon' }
const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
const h2 = (page: Page) => page.locator('.answer h2')
const step = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name}`) }).click()
const last = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('sunnyside:last') ?? 'null') as Scene | null)
const TABS = ['Sun', 'Plants', 'Desk', 'Heat', 'Your room']
const DONE = { Sun: /Sun on the floor|No direct sun/, Plants: /would|Too dim/, Desk: /eyes/, Heat: /kWh|rooms|windows/, 'Your room': /Make it your place/ } as Record<string, RegExp>

async function open(page: Page, path = './') {
  const errors: string[] = []
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(path)
  await expect(h2(page)).toContainText(DONE.Sun, { timeout: 20_000 })
  return errors
}
async function sane(page: Page) {
  const text = await page.locator('body').innerText()
  expect(text).not.toMatch(/NaN|null|undefined|Infinity|(^|[\s(])-\d/m)
}
async function everyTab(page: Page) {
  for (const name of TABS) {
    await tab(page, name)
    await expect(h2(page)).toContainText(DONE[name], { timeout: 20_000 })
    await sane(page)
  }
}

test('floor slider moves buildings, not the slab', async ({ page }) => {
  await open(page)
  await tab(page, 'Your room')
  await step(page, 'Size')
  await page.getByRole('button', { name: 'Balcony', exact: true }).click()
  await expect.poll(async () => (await last(page))?.blocks.length).toBe(3)
  const before = (await last(page))!
  await page.getByLabel(/^Floor/).fill('0')
  await expect.poll(async () => (await last(page))?.up).toBe(0)
  for (const [i, b] of (await last(page))!.blocks.entries()) expect(b.y0).toBeCloseTo(before.blocks[i].y0 + (b.kind === 'slab' ? 0 : 9))
})

test('sides keep distance and offset, sliders never make a block jump', async ({ page }) => {
  await open(page)
  await tab(page, 'Your room')
  await step(page, 'Outside')
  await page.getByRole('button', { name: 'Add a building' }).click()
  const box = page.locator('fieldset').last(), sel = box.getByRole('combobox')
  await expect(sel).toHaveValue('front')
  await box.getByLabel(/^Left or right/).fill('-30')
  for (const side of ['right', 'back', 'left', 'front']) {
    await sel.selectOption(side)
    await expect(sel).toHaveValue(side)
    await expect(box.getByLabel(/^Away/)).toHaveValue('10')
    await expect(box.getByLabel(/^Left or right/)).toHaveValue('-30')
  }
  await sel.selectOption('right')
  await box.getByLabel(/^Left or right/).fill('-39')
  await expect(sel).toHaveValue('right')
  await expect(box.getByLabel(/^Away/)).toHaveValue('10')
  // A preset building stands a fraction of a metre off a whole number: moving it sideways must not change its distance.
  await expect.poll(async () => (await last(page))?.blocks.length).toBe(3)
  const z = (await last(page))!.blocks[0].z
  await page.locator('fieldset').first().getByLabel(/^Left or right/).fill('3')
  await expect.poll(async () => (await last(page))?.blocks[0].x).toBe(3)
  expect((await last(page))!.blocks[0].z).toBeCloseTo(z, 6)
})

test('garden and corner presets name believable sides', async ({ page }) => {
  await open(page)
  await tab(page, 'Your room')
  for (const [name, want] of [['Garden', ['back', 'left', 'right', 'front']], ['Corner room', ['front', 'right']]] as const) {
    await step(page, 'Size')
    await page.getByRole('button', { name, exact: true }).click()
    await step(page, 'Outside')
    await expect(page.locator('fieldset')).toHaveCount(want.length)
    const got: string[] = []
    for (const f of await page.locator('fieldset').all()) got.push(await f.getByRole('combobox').inputValue())
    expect(got).toEqual(want)
  }
})

test('compare places: save twice, delete, undo, open', async ({ page }) => {
  const errors = await open(page)
  await page.getByRole('button', { name: 'Compare places' }).click()
  const rows = page.locator('.places li')
  await page.getByRole('button', { name: 'Save this one' }).click()
  await page.getByRole('button', { name: 'Close' }).click()
  await tab(page, 'Your room')
  await page.getByLabel('City or town').fill('Helsinki')
  await page.locator('.found button').first().click()
  await tab(page, 'Sun')
  await page.getByRole('button', { name: 'Compare places' }).click()
  await page.getByRole('button', { name: 'Save this one' }).click()
  await expect(rows).toHaveCount(2)
  await expect(rows.filter({ hasText: 'of the floor' })).toHaveCount(2, { timeout: 20_000 })
  await rows.first().getByRole('button', { name: /^Delete/ }).click()
  await expect(rows).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(rows).toHaveCount(2)
  await rows.first().getByRole('button', { name: 'Open' }).click()
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(page.locator('header p')).toContainText('Lisbon')
  expect(errors).toEqual([])
})

test('storage that refuses shows a message', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('full') } })
  const errors = await open(page)
  await page.getByRole('button', { name: 'Compare places' }).click()
  await page.getByRole('button', { name: 'Save this one' }).click()
  await expect(page.getByText('This browser would not save it.')).toBeVisible()
  await expect(page.locator('.places li')).toHaveCount(0)
  expect(errors).toEqual([])
})

const places: [string, number, number, string][] = [
  ['Tromso', 69.65, 18.96, 'Europe/Oslo'], ['Quito', -0.18, -78.47, 'America/Guayaquil'],
  ['Sydney', -33.87, 151.21, 'Australia/Sydney'], ['Kathmandu', 27.72, 85.32, 'Asia/Kathmandu'],
]
for (const [name, lat, lon, tz] of places) for (const month of [6, 12]) {
  test(`${name} in month ${month} reads sensibly and plays forward`, async ({ page }) => {
    await page.clock.setSystemTime(new Date(Date.UTC(2026, month - 1, 21, 10)))
    const errors = await open(page, './' + toLink(preset('studio', { name, lat, lon, tz })))
    await everyTab(page)
    const band = page.getByRole('slider', { name: 'Date and time' }), seen: number[] = [], before = (await band.getAttribute('aria-valuetext'))!
    await page.getByRole('button', { name: 'Play the day' }).click()
    // Pressing play goes back to sunrise first, and on a slow machine that frame can come late.
    await expect(band).not.toHaveAttribute('aria-valuetext', before)
    for (let i = 0; i < 5; i++) {
      await page.waitForTimeout(400)
      const [h, m] = (await band.getAttribute('aria-valuetext'))!.split(', ')[1].split(':').map(Number)
      seen.push(h * 60 + m)
    }
    const moved = seen.slice(1).map((v, i) => (v - seen[i] + 1440) % 1440)
    expect(Math.max(...moved)).toBeLessThan(720)
    expect(moved.reduce((a, b) => a + b)).toBeGreaterThan(20)
    await sane(page)
    expect(errors).toEqual([])
  })
}

test('typed coordinates far north', async ({ page }) => {
  const errors = await open(page)
  await tab(page, 'Your room')
  await page.getByLabel('City or town').fill('78.2, 15.6')
  await page.locator('.found button').first().click()
  await expect(page.locator('header p')).toContainText('78.2, 15.6')
  await everyTab(page)
  expect(errors).toEqual([])
})

const base = preset('studio', lisbon)
const win = base.openings[0]
const rooms: [string, Scene][] = [
  ['no windows', { ...base, openings: [] }],
  ['12 windows', { ...base, openings: Array.from({ length: 12 }, (_, i) => ({ ...win, wall: (['front', 'right', 'back', 'left'] as const)[i % 4] })) }],
  ['smallest', { ...base, w: 2, d: 2, h: 2.2, desk: { x: 0, z: 0, turn: 0 } }],
  ['largest', { ...base, w: 10, d: 10, h: 4.5 }],
  ...(['studio', 'corner', 'balcony', 'garden'] as const).map((id): [string, Scene] => [id, preset(id, lisbon)]),
]
for (const [name, scene] of rooms) test(`every tab: ${name}`, async ({ page }) => {
  const errors = await open(page, './' + toLink(scene))
  await everyTab(page)
  if (scene.openings.length === 12) {
    await step(page, 'Windows')
    await expect(page.getByRole('button', { name: 'Add a window' })).toHaveCount(0)
  }
  expect(errors).toEqual([])
})

test('hostile links are ignored or shown as text', async ({ page }) => {
  let dialogs = 0
  page.on('dialog', (d) => { dialogs++; void d.dismiss() })
  for (const hash of ['#1.!!%%junk', '#1.aGVsbG8', '#1.' + 'A'.repeat(20_000)]) {
    await page.goto('about:blank')
    const errors = await open(page, './' + hash)
    await expect(page.locator('header p')).toContainText('Lisbon')
    expect(errors).toEqual([])
  }
  const evil = '<img src=x onerror=alert(1)>'
  await page.goto('about:blank')
  await open(page, './' + toLink({ ...base, name: evil }))
  await expect(page.locator('header p')).toContainText(evil)
  await expect(page.locator('img[src="x"]')).toHaveCount(0)
  expect(dialogs).toBe(0)
})

test('keyboard only', async ({ page }) => {
  await open(page)
  const reached = new Set<string>()
  for (let i = 0; i < 30; i++) {
    await page.keyboard.press('Tab')
    reached.add(await page.evaluate(() => (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '').trim()))
  }
  for (const name of [...TABS, 'Date and time', 'Pause', 'Now', 'Compare places', 'Summer']) expect(reached).toContain(name)
  const band = page.getByRole('slider', { name: 'Date and time' })
  await band.focus()
  const before = await band.getAttribute('aria-valuetext')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await expect(band).not.toHaveAttribute('aria-valuetext', before!)
  const compare = page.getByRole('button', { name: 'Compare places' })
  await compare.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(compare).toBeFocused()
  await tab(page, 'Your room')
  await step(page, 'Which way')
  const dial = page.getByRole('slider', { name: 'Which way the front faces' })
  await dial.focus()
  const facing = Number(await dial.getAttribute('aria-valuenow'))
  await page.keyboard.press('ArrowRight')
  await expect(dial).toHaveAttribute('aria-valuenow', String((facing + 5) % 360))
})

for (const [size, width, height] of [['wide', 1360, 860], ['phone', 390, 844]] as const) for (const [when, key] of [['day', 'noon'], ['night', 'night']] as const) {
  test(`axe, ${size}, ${when}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await open(page)
    const band = page.getByRole('slider', { name: 'Date and time' })
    await band.focus()
    for (let i = 0; i < 144; i++) await page.keyboard.press(key === 'noon' ? 'ArrowDown' : 'ArrowUp')
    if (key === 'noon') for (let i = 0; i < 50; i++) await page.keyboard.press('ArrowUp')
    const scan = async (where: string) => {
      await page.waitForTimeout(600)
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect.soft(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)).toEqual([])
    }
    for (const name of ['Plants', 'Desk', 'Heat']) {
      await tab(page, name)
      await expect(h2(page)).toContainText(DONE[name], { timeout: 20_000 })
      await scan(name)
    }
    await tab(page, 'Sun')
    await page.getByRole('button', { name: 'Compare places' }).click()
    await page.getByRole('button', { name: 'Save this one' }).click()
    await expect(page.locator('.places li')).toContainText('of the floor', { timeout: 20_000 })
    await scan('dialog')
  })
}

test('reduced motion: nothing plays by itself', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  const band = page.getByRole('slider', { name: 'Date and time' })
  const before = await band.getAttribute('aria-valuetext')
  await page.waitForTimeout(2000)
  await expect(band).toHaveAttribute('aria-valuetext', before!)
  await expect(page.getByRole('button', { name: 'Play the day' })).toHaveAttribute('aria-pressed', 'false')
})
