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
  await expect(page).toHaveURL('/setup')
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
  await page.goto('/projects?view=previous')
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

test('an unexpected setup status cannot authorize a session check', async ({ page }) => {
  let checks = 0
  await page.route('/api/setup', (route) => route.fulfill({ status: 201, json: { needed: false } }))
  await page.route('/api/me', (route) => {
    checks++
    return route.fulfill({ status: 401 })
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toHaveText('The server could not complete the request.')
  expect(checks).toBe(0)
})

test('a session check times out after 15 seconds and waits for manual retry', async ({ page }) => {
  const start = new Date('2026-01-01T00:00:00Z')
  await page.clock.install({ time: start })
  await page.clock.pauseAt(new Date(start.getTime() + 1000))
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  let checks = 0
  await page.route('/api/me', (route) => {
    checks++
    if (checks > 1) return route.fulfill({ status: 401 })
  })
  await page.goto('/')
  await expect.poll(() => checks).toBe(1)
  await page.clock.fastForward(14999)
  await expect(page.getByRole('main')).toHaveText('Loading…')
  await page.clock.fastForward(1)
  await expect(page.getByRole('alert')).toHaveText('The request timed out.')
  await page.clock.fastForward(60000)
  await page.clock.resume()
  expect(checks).toBe(1)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Welcome back')
  expect(checks).toBe(2)
})

for (const screen of ['login', 'setup']) {
  test(`offline history preserves the ${screen} form on reconnect`, async ({ page, context }) => {
    await page.clock.install()
    await page.route('/api/setup', (route) =>
      route.fulfill({ json: { needed: screen === 'setup' } }),
    )
    await page.route('/api/me', (route) =>
      route.fulfill({ status: 401, json: { code: 'unauthenticated' } }),
    )
    await page.route('/api/login', (route) =>
      route.fulfill({
        status: 429,
        headers: { 'Retry-After': '60' },
        json: { code: 'too_many_attempts' },
      }),
    )
    await page.goto('/')
    const email = page.getByLabel('Email')
    const password = page.getByLabel('Password', { exact: true })
    await email.fill('owner@example.org')
    await password.fill('sample password')
    const submit = page.getByRole('button', { name: 'Sign in' })
    if (screen === 'login') {
      await submit.click()
      await expect(page.getByRole('alert')).toContainText('Too many attempts')
    }
    await context.setOffline(true)
    await page.evaluate(() => {
      history.pushState({}, '', '#form')
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
    })
    await page.goBack()
    const checked = page.waitForResponse(screen === 'login' ? '**/api/me' : '**/api/setup')
    await context.setOffline(false)
    await checked
    await expect(email).toBeVisible()
    await expect(email).toHaveValue('owner@example.org')
    await expect(password).toHaveValue('sample password')
    if (screen === 'login') {
      await expect(submit).toBeDisabled()
      await page.clock.fastForward(60000)
      await expect(submit).toBeEnabled()
    }
  })
}
