import { serveAccountPage } from './account-page'
import { expect, test, type Page } from '@playwright/test'

const email = 'owner@example.org'
const password = ' keep spaces '
const unauthorized = { status: 401, json: { code: 'unauthenticated' } }
test.use({ locale: 'uk-UA' })
test.beforeEach(async ({ page }) => {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill(unauthorized))
  await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
  await page.route('/api/login', (route) => route.abort())
})

async function fill(page: Page) {
  await page.goto('/')
  await expect(page.getByLabel('Email')).toBeVisible()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
}

test('Enter signs in once and waits for a fresh session after changing theme', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await fill(page)
  const pass = page.getByLabel('Password', { exact: true })
  await expect(pass).toHaveAttribute('autocomplete', 'current-password')
  await expect(page.getByLabel('Email')).toHaveAttribute('autocomplete', 'username')
  await page.getByRole('button', { name: 'Show password' }).click()
  await expect(pass).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Hide password' }).click()
  await page.getByRole('button', { name: 'Theme' }).click()
  await page.getByRole('menuitemradio', { name: 'Graphite' }).click()
  await expect(pass).toHaveValue(password)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const posts: unknown[] = []
  await page.route('/api/login', (route) => {
    posts.push(route.request().postDataJSON())
    return route.fulfill({ json: { email } })
  })
  const ready = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await ready.promise
    await route.fulfill({ json: { email } })
  })
  const checking = page.waitForRequest('**/api/me')
  await pass.press('Enter')
  await checking
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveAttribute('aria-busy', 'true')
  const projects = page.getByRole('heading', { name: 'Projects', exact: true })
  await expect(projects).toHaveCount(0)
  ready.resolve(undefined)
  await expect(projects).toBeVisible()
  expect(posts).toEqual([{ email, password }])
  await expect(page).toHaveURL('/projects')
})

test('validation and credential errors keep focus and values on the form', async ({ page }) => {
  let attempts = 0
  await page.route('/api/login', (route) => {
    attempts++
    return route.fulfill({ status: 401, json: { code: 'invalid_credentials' } })
  })
  await page.goto('/login')
  const submit = page.getByRole('button', { name: 'Sign in' })
  const address = page.getByLabel('Email')
  const pass = page.getByLabel('Password', { exact: true })
  const error = page.getByRole('alert')
  await address.fill('invalid')
  await submit.click()
  await expect(error).toHaveText('Enter a valid email address.')
  await expect(address).toBeFocused()
  await address.fill(email)
  await submit.click()
  await expect(error).toHaveText('Enter your password.')
  await expect(pass).toBeFocused()
  expect(attempts).toBe(0)
  await pass.fill(password)
  for (const value of [email, 'unknown@example.org']) {
    await address.fill(value)
    await submit.click()
    await expect(error).toHaveText('Incorrect email or password.')
    await expect(pass).toBeFocused()
    await expect(pass).toHaveValue(password)
    await expect(page).toHaveURL('/login')
  }
  expect(attempts).toBe(2)
})

test('Retry-After prevents attempts until each deadline', async ({ page }) => {
  const start = new Date('2026-01-01T00:00:00Z')
  await page.clock.install({ time: start })
  await page.clock.pauseAt(new Date(start.getTime() + 1000))
  const limits = ['2', new Date(start.getTime() + 4000).toUTCString()]
  let attempts = 0
  await page.route('/api/login', (route) => {
    attempts++
    return route.fulfill({
      status: 429,
      headers: { 'Retry-After': limits.shift() ?? '0' },
      json: { code: 'too_many_attempts' },
    })
  })
  await fill(page)
  const submit = page.getByRole('button', { name: 'Sign in' })
  for (const message of [
    'Too many attempts. Try again in 2 seconds.',
    'Too many attempts. Try again in 1 second.',
  ]) {
    await submit.click()
    await expect(page.getByRole('alert')).toHaveText(message)
    await expect(submit).toBeDisabled()
    await page.clock.fastForward(1000)
    if (limits.length) {
      await expect(page.getByRole('alert')).toHaveText('Too many attempts. Try again in 1 second.')
      await expect(submit).toBeDisabled()
      await page.clock.fastForward(1000)
    }
    await expect(submit).toBeEnabled()
    await expect(page.getByRole('alert')).toHaveCount(0)
  }
  await page.clock.fastForward(60000)
  expect(attempts).toBe(2)
})

test('a rejected session cookie explains how to sign in again', async ({ page }) => {
  await fill(page)
  await page.route('/api/login', (route) => route.fulfill({ json: { email } }))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText(/HTTPS.*cookies/)
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(password)
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
})

for (const failure of ['disconnect', 'server', 'lost login response']) {
  test(`retry only checks the session after ${failure}`, async ({ page }) => {
    await fill(page)
    let posts = 0
    await page.route('/api/login', (route) => {
      posts++
      return failure === 'lost login response' ? route.abort() : route.fulfill({ json: { email } })
    })
    await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
    await page.route(
      '/api/me',
      (route) =>
        failure === 'server'
          ? route.fulfill({ status: 503, json: { code: 'internal_error' } })
          : route.abort(),
      { times: 1 },
    )
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
    expect(posts).toBe(1)
  })
}

test('reconnecting never submits an offline sign-in', async ({ page, context }) => {
  await fill(page)
  let attempts = 0
  await page.route('/api/login', (route) => {
    attempts++
    return route.fulfill({ status: 503, json: { code: 'unexpected' } })
  })
  await context.setOffline(true)
  const submit = page.getByRole('button', { name: 'Sign in' })
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('You’re offline.')
  await context.setOffline(false)
  await expect(submit).toBeEnabled()
  expect(attempts).toBe(0)
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('The server could not complete the request.')
  expect(attempts).toBe(1)
})

test('warn before typing on remote HTTP only', async ({ page, baseURL }) => {
  await serveAccountPage(page, baseURL, 'login')
  for (const origin of [
    'http://analytics.example',
    'https://analytics.example',
    'http://localhost',
    'http://127.0.0.2',
    'http://[::1]',
  ]) {
    await page.goto(origin, { waitUntil: 'networkidle' })
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.getByText(/HTTPS.*password.*cookie/)).toHaveCount(
      origin === 'http://analytics.example' ? 1 : 0,
    )
  }
})

test('a timed out sign-in checks the session and retries only that read', async ({ page }) => {
  await page.clock.install()
  await fill(page)
  let posts = 0
  let checks = 0
  await page.route('/api/login', () => {
    posts++
  })
  await page.route('/api/me', (route) => {
    checks++
    return checks === 1 ? route.abort() : route.fulfill({ json: { email } })
  })
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect.poll(() => posts).toBe(1)
  await page.clock.fastForward(15000)
  await expect(page.getByRole('alert')).toBeVisible()
  await page.clock.fastForward(60000)
  expect(checks).toBe(1)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  expect(checks).toBe(2)
  expect(posts).toBe(1)
})

test('losing connectivity during sign-in leaves only a session check on reconnect', async ({
  page,
  context,
}) => {
  await fill(page)
  let posts = 0
  await page.route('/api/login', async (route) => {
    posts++
    await context.setOffline(true)
    await route.abort()
  })
  await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toHaveText('You’re offline.')
  await context.setOffline(false)
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  expect(posts).toBe(1)
})

test('a sign-in timeout explains why no session was confirmed', async ({ page }) => {
  await page.clock.install()
  await fill(page)
  let posts = 0
  await page.route('/api/login', () => {
    posts++
  })
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect.poll(() => posts).toBe(1)
  await page.clock.fastForward(15000)
  await expect(page.getByRole('alert')).toHaveText('The request timed out.')
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  expect(posts).toBe(1)
})

test('a non-HTTP date in Retry-After does not lock sign-in', async ({ page }) => {
  await page.route('/api/login', (route) =>
    route.fulfill({
      status: 429,
      headers: { 'Retry-After': '2099-01-01' },
      json: { code: 'too_many_attempts' },
    }),
  )
  await fill(page)
  const submit = page.getByRole('button', { name: 'Sign in' })
  await submit.click()
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(submit).toBeEnabled()
})

test('sign-in returns to a projects bookmark and rejects external destinations', async ({
  page,
}) => {
  await page.route('/api/login', (route) => route.fulfill({ json: { email } }))
  for (const path of [
    '/projects#saved',
    '/projects/new',
    '/login?returnTo=//example.org',
    '/login?returnTo=https://example.org',
  ]) {
    await page.goto(path)
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page).toHaveURL(/\/login(?:\?|$)/)
    await page.route('/api/me', (route) => route.fulfill({ json: { email } }), { times: 1 })
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(path.startsWith('/projects') ? path : '/projects')
  }
})

test.describe('password visibility on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 } })
  test('explains the current action and toggles on the first tap', async ({ page }) => {
    await fill(page)
    const toggle = page.getByRole('button', { name: 'Show password' })
    await page.keyboard.press('Tab')
    await expect(toggle).toBeFocused()
    const hint = page.getByRole('tooltip')
    await expect(hint).toHaveText('Show password')
    await toggle.tap()
    await expect(page.getByLabel('Password', { exact: true })).toHaveAttribute('type', 'text')
    await expect(hint).toBeHidden()
    await page.getByRole('button', { name: 'Hide password' }).hover()
    await expect(hint).toHaveText('Hide password')
  })
})

test('the password, sign-in error and last action are reachable above a phone keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await fill(page)
  await page.evaluate(() => {
    const viewport = window.visualViewport
    if (!viewport) throw new Error('Missing visual viewport')
    Object.defineProperty(viewport, 'height', { value: 260 })
    viewport.dispatchEvent(new Event('resize'))
  })
  const field = page.getByLabel('Password', { exact: true })
  await expect
    .poll(() => field.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(260)
  await page.route('/api/login', (route) => route.fulfill({ json: { email } }))
  await field.press('Enter')
  const alert = page.getByRole('alert')
  await expect(alert).toBeFocused()
  await expect
    .poll(() => alert.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(260)
  await page.keyboard.press('Tab')
  const submit = page.getByRole('button', { name: 'Sign in' })
  await expect(submit).toBeFocused()
  await expect
    .poll(() => submit.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(260)
})
