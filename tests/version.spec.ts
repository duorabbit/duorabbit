import { expect, test, type Route } from '@playwright/test'

test('the page shows the version that the API returns', async ({ page, request }) => {
  const response = await request.get('/api/version')
  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toBe('no-store')
  const { version } = (await response.json()) as { version: string }
  expect(version).not.toBe('')

  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText(`Version ${version}`)
})

const failures: [string, (route: Route) => Promise<void>][] = [
  ['does not answer', (route) => route.abort()],
  [
    'answers with an error',
    (route) => route.fulfill({ status: 500, json: { code: 'internal_error' } }),
  ],
]
for (const [name, fail] of failures) {
  test(`the page says that the version is loading, then that the server ${name}`, async ({
    page,
  }) => {
    const seen = Promise.withResolvers<undefined>()
    await page.route('/api/version', async (route) => {
      await seen.promise
      await fail(route)
    })
    await page.goto('/')
    await expect(page.getByRole('status')).toHaveText('Loading the version…')
    seen.resolve(undefined)
    await expect(page.getByRole('status')).toContainText('The server did not return its version')
  })
}
