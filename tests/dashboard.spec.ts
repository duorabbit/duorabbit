import { expect, test } from '@playwright/test'

test('the root shows the dashboard and talks to its own server alone', async ({
  page,
  baseURL,
}) => {
  const errors: string[] = []
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  const requested: string[] = []
  page.on('request', (request) => requested.push(request.url()))

  await page.goto('/', { waitUntil: 'networkidle' })

  await expect(page.getByRole('heading', { name: 'duorabbit' })).toBeVisible()
  expect(errors).toEqual([])
  expect(requested.filter((url) => new URL(url).origin !== baseURL)).toEqual([])
})
