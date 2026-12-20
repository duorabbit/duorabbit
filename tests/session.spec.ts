import { expect, test } from '@playwright/test'

const owner = 'owner@example.org'
const expired = { status: 401, json: { code: 'unauthenticated' } }

test.beforeEach(async ({ context }) => {
  await context.route('/api/**', (route) => route.abort())
  await context.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await context.route('/api/me', (route) => route.fulfill({ json: { email: owner } }))
  await context.route('/api/projects', (route) => route.fulfill({ json: [] }))
})

test('sign out from an empty workspace requires confirmation and an explicit retry', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark' })
  let attempts = 0
  await page.route('/api/logout', (route) =>
    route.fulfill({ status: ++attempts === 1 ? 503 : 204 }),
  )
  await page.goto('/')
  await expect(page.getByText(owner)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const button = page.getByRole('button', { name: 'Sign out' })
  await context.setOffline(true)
  await button.click()
  await expect(page.getByRole('alert')).toContainText('offline')
  await context.setOffline(false)
  await expect(button).toBeEnabled()
  expect(attempts).toBe(0)
  await button.click()
  await expect(page.getByRole('alert')).toContainText('Could not confirm')
  await button.press('Enter')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByText(owner)).toHaveCount(0)
  expect(attempts).toBe(2)
})

test('a protected 401 ends both sessions even while me still returns success', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByText(owner)).toBeVisible()
  let checks = 0
  await page.route('/api/projects', (route) => {
    checks++
    return route.fulfill(expired)
  })
  await page.goto('/')
  for (const tab of [page, other]) {
    await expect(tab.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(tab.getByText(owner)).toHaveCount(0)
  }
  expect(checks).toBe(1)
})

test('returning to a background tab keeps private data hidden until a fresh check', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByText(owner)).toBeVisible()
  const ready = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await ready.promise
    await route.fulfill(expired)
  })
  // Headless Chromium keeps every tab visible.
  async function setHidden(hidden: boolean) {
    await page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  }
  await setHidden(true)
  await expect(page.getByText(owner)).toBeHidden()
  await setHidden(false)
  await expect(page.getByRole('status')).toHaveText('Loading…')
  await expect(page.getByText(owner)).toBeHidden()
  ready.resolve(undefined)
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
})

test('sign-out cancels a late login confirmation and Back cannot restore projects', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByText(owner)).toBeVisible()
  await other.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await page.goto('/previous')
  await expect(page.getByText(owner)).toBeVisible()
  await page.route('/api/me', (route) => route.fulfill(expired))
  await page.goto('/')
  await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
  const email = page.getByLabel('Email')
  const password = page.getByLabel('Password', { exact: true })
  async function signIn() {
    await email.fill(owner)
    await password.fill('example password')
    await password.press('Enter')
  }
  await expect(email).toBeVisible()
  const pending = Promise.withResolvers<undefined>()
  await page.route(
    '/api/me',
    async (route) => {
      await pending.promise
      await route.fulfill({ json: { email: owner } })
    },
    { times: 1 },
  )
  const checking = page.waitForRequest('**/api/me')
  await signIn()
  const confirmation = await checking
  const cancelled = page.waitForEvent('requestfailed', (request) => request === confirmation)
  await other.getByRole('button', { name: 'Sign out' }).click()
  await expect(email).toHaveValue('')
  await expect(password).toHaveValue('')
  pending.resolve(undefined)
  await cancelled
  await expect(email).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByText(owner)).toHaveCount(0)
  await page.route('/api/me', (route) => route.fulfill({ json: { email: owner } }))
  await signIn()
  await expect(page.getByText(owner)).toBeVisible()
})

test('another tab signing out discards the project draft before the next login', async ({
  page,
  context,
}) => {
  await page.goto('/')
  const create = page.getByRole('button', { name: 'New project' })
  await create.click()
  const name = page.getByLabel('Project name')
  await name.fill('Private draft')
  const other = await context.newPage()
  await other.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await other.goto('/')
  await other.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Email')).toBeVisible()
  await expect(name).toHaveCount(0)
  await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
  await page.getByLabel('Email').fill(owner)
  await page.getByLabel('Password', { exact: true }).fill('example password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await create.click()
  await expect(name).toHaveValue('')
})

for (const outcome of ['401', 'success']) {
  test(`a new login with the same email supersedes a pending ${outcome} in another tab`, async ({
    page,
    context,
  }) => {
    const release = Promise.withResolvers<undefined>()
    const started = page.waitForRequest('**/api/projects')
    await page.route(
      '/api/projects',
      async (route) => {
        await release.promise
        await route.fulfill(
          outcome === '401'
            ? expired
            : {
                json: [
                  {
                    id: 'z3v5x2mq7tbz',
                    name: 'Private project',
                    description: '',
                    allowed_domains: [],
                    time_zone: 'UTC',
                    has_picture: false,
                  },
                ],
              },
        )
      },
      { times: 1 },
    )
    await page.goto('/')
    const old = await started
    const cancelled = page.waitForEvent('requestfailed', (req) => req === old)
    const other = await context.newPage()
    await other.route('/api/me', (route) => route.fulfill(expired), { times: 1 })
    await other.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
    await other.goto('/')
    await other.getByLabel('Email').fill(owner)
    await other.getByLabel('Password', { exact: true }).fill('example password')
    await other.getByRole('button', { name: 'Sign in' }).click()
    await expect(other.getByText(owner)).toBeVisible()
    await expect(page.getByText('No projects yet')).toBeVisible()
    release.resolve(undefined)
    await cancelled
    await expect(page.getByText('Private project')).toHaveCount(0)
    await expect(other.getByText(owner)).toBeVisible()
  })
}

test('a forbidden sign-out preserves the session and explains the denial', async ({ page }) => {
  await page.route('/api/logout', (route) => route.fulfill({ status: 403 }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('alert')).toContainText('permission')
  await expect(page.getByText(owner)).toBeVisible()
})

test('a delayed sign-out signal cannot end the next session', async ({ page, context }) => {
  const other = await context.newPage()
  await other.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
  for (const tab of [page, other]) {
    await tab.goto('/')
    await expect(tab.getByText('No projects yet')).toBeVisible()
  }
  // Replay the real browser message without depending on its format.
  const replay = await other.evaluateHandle(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- replay binds the original sender with call
    const original = BroadcastChannel.prototype.postMessage
    const pending: (() => void)[] = []
    BroadcastChannel.prototype.postMessage = function (value: unknown) {
      pending.push(() => {
        original.call(this, value)
      })
      original.call(this, value)
    }
    return () => {
      BroadcastChannel.prototype.postMessage = original
      for (const send of pending) send()
      return pending.length
    }
  })
  await other.getByRole('button', { name: 'Sign out' }).click()
  await page.getByLabel('Email').fill(owner)
  await page.getByLabel('Password', { exact: true }).fill('example password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  for (const tab of [page, other]) await expect(tab.getByText('No projects yet')).toBeVisible()
  expect(await replay.evaluate((send) => send())).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(page.getByLabel('Project name')).toBeVisible()
})
