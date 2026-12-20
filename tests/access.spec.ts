import { expect, test } from '@playwright/test'

test('a new server only offers setup after the check', async ({ page }) => {
  const ready = Promise.withResolvers<undefined>()
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/api/')) requests.push(new URL(request.url()).pathname)
  })
  await page.route('/api/setup', async (route) => {
    await ready.promise
    await route.fulfill({ json: { needed: true } })
  })
  await page.goto('/projects')
  await expect(page.getByRole('main')).toHaveText('Loading…')
  ready.resolve(undefined)
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  expect(requests).toEqual(['/api/setup'])
})

test('reload and history wait for a fresh session before showing projects', async ({ page }) => {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
  let signedIn = true
  let ready = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await ready.promise
    await route.fulfill(
      signedIn
        ? { json: { email: 'owner@example.org' } }
        : { status: 401, json: { code: 'unauthenticated' } },
    )
  })
  await page.goto('/account')
  const heading = page.getByRole('heading', { level: 1 })
  await expect(page.getByRole('main')).toHaveText('Loading…')
  ready.resolve(undefined)
  await expect(heading).toHaveText('Projects')
  await page.reload()
  await expect(heading).toHaveText('Projects')
  await page.goto('/projects')
  await expect(heading).toHaveText('Projects')
  signedIn = false
  ready = Promise.withResolvers<undefined>()
  await page.goBack()
  await expect(page.getByRole('main')).toHaveText('Loading…')
  ready.resolve(undefined)
  await expect(heading).toHaveText('Welcome back')
  await page.goForward()
  await expect(heading).toHaveText('Welcome back')
})

for (const [failure, message] of [
  ['offline', 'You’re offline.'],
  ['disconnect', 'Could not reach the server.'],
  ['server', 'The server could not complete the request.'],
] as const) {
  test(`retry after ${failure}`, async ({ page, context }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
    await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
    await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
    await page.route(
      '/api/me',
      async (route) => {
        if (failure === 'offline') await context.setOffline(true)
        if (failure === 'server') await route.fulfill({ status: 503, body: 'Unavailable' })
        else await route.abort()
      },
      { times: 1 },
    )
    await page.goto('/')
    await expect(page.getByRole('alert')).toHaveText(message)
    await expect(page.getByRole('heading')).toHaveCount(0)
    const retry = page.getByRole('button', { name: 'Try again' })
    const box = await retry.boundingBox()
    expect(box?.height).toBeGreaterThanOrEqual(44)
    expect(box?.width).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    await context.setOffline(false)
    await page.keyboard.press('Tab')
    await expect(retry).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects')
  })
}

test('an unexpected response cannot open the workspace', async ({ page }) => {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: true } }))
  await page.goto('/')
  await expect(page.getByRole('alert')).toHaveText('The server could not complete the request.')
  await expect(page.getByRole('heading')).toHaveCount(0)
})
