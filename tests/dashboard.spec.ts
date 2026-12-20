import { expect, test } from '@playwright/test'

test('the root shows the dashboard and talks to its own server alone', async ({
  page,
  baseURL,
}) => {
  const errors: string[] = []
  page.on('console', (message) => {
    // Chromium reports the expected response for a visitor without a session.
    if (baseURL && message.location().url === baseURL + '/api/me' && message.text().includes('401'))
      return
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', (error) => errors.push(error.message))
  const requested: string[] = []
  page.on('request', (request) => requested.push(request.url()))

  await page.goto('/', { waitUntil: 'networkidle' })

  await expect(
    page.getByRole('heading', { name: /Create your account|Welcome back/ }),
  ).toBeVisible()
  expect(errors).toEqual([])
  expect(requested.filter((url) => new URL(url).origin !== baseURL)).toEqual([])
})

test('any address of the dashboard opens the application directly', async ({ page }) => {
  const response = await page.goto('/sites/example.com/settings')
  expect(response?.status()).toBe(200)
  await expect(
    page.getByRole('heading', { name: /Create your account|Welcome back/ }),
  ).toBeVisible()
})

for (const path of ['/_nuxt/missing.js', '/_nuxt/', '/_nuxt', '/_nuxt/builds', '/_nuxt/builds/']) {
  test(`${path} is not a file of the build: 404 without a page or a listing`, async ({
    request,
  }) => {
    const response = await request.get(path, { maxRedirects: 0 })
    expect(response.status()).toBe(404)
    expect(response.headers()['content-type']).toMatch(/^text\/plain/)
  })
}

for (const path of ['/livez', '/script.js', '/', '/sites/example.com/settings']) {
  test(`${path} answers GET and HEAD and refuses other methods`, async ({ request }) => {
    expect((await request.get(path)).status()).toBe(200)
    expect((await request.head(path)).status()).toBe(200)
    for (const method of ['POST', 'DELETE', 'OPTIONS']) {
      const refused = await request.fetch(path, { method })
      expect(refused.status(), method).toBe(405)
      expect(refused.headers()['allow'], method).toBe('GET, HEAD')
    }
  })
}

test('the browser asks for the page every time and keeps hashed assets for good', async ({
  page,
  request,
}) => {
  const script = page.waitForResponse((response) => response.request().resourceType() === 'script')
  const loaded = await page.goto('/')
  expect(loaded?.headers()['cache-control']).toBe('no-cache')
  const latest = await request.get('/_nuxt/builds/latest.json')
  expect(latest.status()).toBe(200)
  expect(latest.headers()['cache-control']).toBe('no-cache')

  const asset = await script
  expect(asset.url()).toContain('/_nuxt/')
  expect(asset.headers()['cache-control']).toBe('public, max-age=31536000, immutable')
  expect((await request.head(asset.url())).status()).toBe(200)
})

test('no cache answers /livez instead of the server', async ({ request }) => {
  expect((await request.get('/livez')).headers()['cache-control']).toBe('no-cache')
})
