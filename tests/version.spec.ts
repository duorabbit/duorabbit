import { expect, test } from '@playwright/test'

test('the API returns the server version without caching', async ({ request }) => {
  const response = await request.get('/api/version')
  expect(response.status()).toBe(200)
  expect(response.headers()['cache-control']).toBe('no-store')
  const { version } = (await response.json()) as { version: string }
  expect(version).not.toBe('')
})
