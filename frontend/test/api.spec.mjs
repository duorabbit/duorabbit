import { build } from 'bun'
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('https://dashboard.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main></main>' }),
  )
  await page.goto('https://dashboard.test/')
  const { outputs } = await build({ entrypoints: ['frontend/app/shared/api.ts'], format: 'esm' })
  await page.route('https://dashboard.test/client.js', async (route) =>
    route.fulfill({ contentType: 'text/javascript', body: await outputs[0].text() }),
  )
})

test('cancellation never forwards a private reason or sends the request', async ({ page }) => {
  let requests = 0
  await page.route('**/api/me', (route) => {
    requests++
    return route.abort()
  })
  const result = await page.evaluate(async () => {
    const { request } = await import('/client.js')
    try {
      await request(AbortSignal.abort(new Error('private')), (api, signal) =>
        api.GET('/api/me', { signal }),
      )
    } catch (error) {
      return [error.name, error.message]
    }
  })
  expect(result[0]).toBe('AbortError')
  expect(result[1]).not.toContain('private')
  expect(requests).toBe(0)
})

for (const [status, kind, code] of [
  [400, 'validation', 'invalid_request'],
  [401, 'unauthorized', 'invalid_credentials'],
  [403, 'forbidden', 'cross_origin'],
  [429, 'rate-limit', 'too_many_attempts'],
  [503, 'server', 'internal_error'],
  [404, 'unknown', undefined],
]) {
  test(`HTTP ${status} preserves only contract error details`, async ({ page }) => {
    await page.route('**/api/me', (route) =>
      route.fulfill({
        status,
        headers: { 'Retry-After': '30' },
        json: { code: code ?? 'private', detail: 'private' },
      }),
    )
    const result = await page.evaluate(async () => {
      const { request, ApiError } = await import('/client.js')
      try {
        await request(new AbortController().signal, (api, signal) => api.GET('/api/me', { signal }))
      } catch (error) {
        if (error instanceof ApiError)
          return {
            kind: error.kind,
            status: error.status,
            code: error.code,
            retryAfter: error.retryAfter,
            description: String(error) + JSON.stringify(error),
          }
      }
    })
    expect(result).toMatchObject({ kind, status, code, retryAfter: '30' })
    expect(result.description).not.toContain('private')
  })
}

test('an operation can shorten its timeout', async ({ page }) => {
  await page.route('**/api/me', () => {})
  const kind = await page.evaluate(async () => {
    const { request } = await import('/client.js')
    try {
      await request(
        new AbortController().signal,
        (api, signal) => api.GET('/api/me', { signal }),
        50,
      )
    } catch (error) {
      return error.kind
    }
  })
  expect(kind).toBe('timeout')
})
