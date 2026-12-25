import { expect, test } from '@playwright/test'

test.use({
  viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, permissions: ['camera', 'accelerometer', 'gyroscope', 'magnetometer'],
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
})

test('tracing the skyline with the phone changes the room, and the camera is let go', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { tracks: MediaStreamTrack[] }
    w.tracks = []
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await ask(c); w.tracks.push(...s.getTracks()); return s }
  })
  await page.goto('./')
  await page.getByRole('navigation').getByRole('button', { name: 'Your room', exact: true }).click()
  await page.getByRole('button', { name: /^Outside/ }).click()
  await page.getByRole('button', { name: 'Trace the skyline' }).click()
  // An upright phone turning from south-east to west with the cross held 20 degrees up.
  await page.evaluate(() => {
    let bearing = 130
    setInterval(() => {
      const e = new Event('deviceorientationabsolute')
      Object.assign(e, { alpha: (360 - bearing) % 360, beta: 110, gamma: 0, absolute: true })
      dispatchEvent(e)
      if ((window as unknown as { sweep?: boolean }).sweep && bearing < 280) bearing += 2
    }, 20)
  })
  await page.getByRole('button', { name: 'Turn on compass' }).click()
  await page.getByRole('button', { name: 'Start tracing' }).click()
  await page.evaluate(() => { (window as unknown as { sweep: boolean }).sweep = true })
  await expect(page.getByText(/(2[89]|3\d) of 72 directions traced/)).toBeVisible({ timeout: 10_000 })
  expect(await page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.map((t) => t.kind + t.readyState))).toEqual(['videolive'])
  await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { tracks: MediaStreamTrack[] }).tracks.map((t) => t.readyState))).toEqual(['ended'])
  // It is remembered with the room, about 20 degrees high in the south-west and flat in the north.
  await expect.poll(() => page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('sunnyside:last') ?? '{}').skyline
    return s && [Math.round(s[41]), s[0]]
  })).toEqual([20, 0])
})
