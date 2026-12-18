import { expect, test } from '@playwright/test'

for (const [method, path] of [
  ['GET', '/api/'],
  ['GET', '/api/missing'],
  ['POST', '/api/missing'],
  ['POST', '/api/version'],
  ['OPTIONS', '/api/version'],
] as const) {
  test(`${method} ${path} is not in the API: 404 with a code instead of a page`, async ({
    request,
  }) => {
    const response = await request.fetch(path, { method })
    expect(response.status()).toBe(404)
    expect(response.headers()['content-type']).toBe('application/json')
    expect(response.headers()['cache-control']).toBe('no-store')
    expect(await response.json()).toEqual({ code: 'route_not_found' })
  })
}
