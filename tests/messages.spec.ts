import { expect, test } from '@playwright/test'

test.use({ locale: 'uk-UA', viewport: { width: 320, height: 568 } })
test('setup and recovery stay in English in a Ukrainian browser', async ({ page }) => {
  await page.route('/api/setup', (route) =>
    route.fulfill({ status: 500, json: { code: 'unexpected' } }),
  )
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('alert')).toHaveText('The server could not complete the request.')
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: true } }))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
})
