import { expect, test } from '@playwright/test'

test.use({ serviceWorkers: 'allow' })

test('works with the network off after the first visit, city search included', async ({ page, context }) => {
  await page.goto('./')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()
  await expect(page.locator('.answer h2')).toContainText(/Sun on the floor|No direct sun/, { timeout: 20_000 })
  await page.getByRole('navigation').getByRole('button', { name: 'Your room', exact: true }).click()
  await page.getByLabel('City or town').fill('Nairobi')
  await expect(page.locator('.found button').first()).toContainText('Kenya')
})
