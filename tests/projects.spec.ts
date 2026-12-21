import { expect, test, type Page } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
})

test('a returning owner sees the invitation only after the empty list arrives', async ({
  page,
}) => {
  const ready = Promise.withResolvers<undefined>()
  await page.route('/api/projects', async (route) => {
    await ready.promise
    await route.fulfill({ json: [] })
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  await expect(page.getByRole('status')).toHaveText('Loading…')
  const invitation = page.getByRole('heading', { name: 'No projects yet' })
  await expect(invitation).toHaveCount(0)
  ready.resolve(undefined)
  await expect(invitation).toBeVisible()
  await expect(page.getByRole('group', { name: 'First setup' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New project' })).toBeVisible()
})

test('active projects keep creation order, including duplicate names and long plain text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const project = {
    id: 'z3v5x2mq7tbz',
    name: '<b>Shop</b>',
    description: '<i>Sale</i>' + 'x'.repeat(480),
    allowed_domains: ['shop.example.org', 'a'.repeat(63) + '.example.org'],
    time_zone: 'Europe/Kyiv',
    has_picture: false,
  }
  await page.route('/api/projects', (route) =>
    route.fulfill({
      json: [
        project,
        { ...project, id: 'k3v5x2mq7tbz', name: 'Removed', delete_at: '2026-12-27T09:30:00Z' },
        { ...project, id: 'a3v5x2mq7tbz', description: '', allowed_domains: [], time_zone: 'UTC' },
      ],
    }),
  )
  await page.goto('/')
  const rows = page.getByRole('listitem')
  await expect(rows.getByRole('heading')).toHaveText([project.name, project.name])
  await expect(rows.first()).toContainText(project.description)
  await expect(rows.first()).toContainText(project.allowed_domains.join(', '))
  await expect(rows.first()).toContainText('Europe/Kyiv')
  await expect(rows.last()).toContainText('All domains')
  await expect(rows.last()).toContainText('UTC')
  await expect(page.getByText('Removed')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'New project' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

const now = new Date('2027-01-01T00:00:00Z')

async function pauseClock(page: Page) {
  await page.clock.install({ time: new Date(now.getTime() - 10000) })
  await page.clock.pauseAt(now)
}

test('projects retry twice with increasing delays before offering a manual retry', async ({
  page,
}) => {
  await pauseClock(page)
  let reads = 0
  await page.route('/api/projects', (route) => {
    reads++
    if (reads === 1) return route.abort()
    if (reads <= 3) return route.fulfill({ status: reads === 2 ? 502 : 504 })
    return route.fulfill({ json: [] })
  })
  const disconnected = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/api/projects'))
  await page.goto('/')
  await disconnected
  await expect(page.getByRole('status')).toHaveText('Loading…')
  await page.clock.fastForward(999)
  expect(reads).toBe(1)
  const second = page.waitForEvent('requestfinished', (r) => r.url().endsWith('/api/projects'))
  await page.clock.fastForward(1)
  await second
  await page.clock.fastForward(1999)
  expect(reads).toBe(2)
  await page.clock.fastForward(1)
  await expect(page.getByRole('alert')).toHaveText('The server could not complete the request.')
  await page.clock.fastForward(60000)
  expect(reads).toBe(3)
  await expect(page.getByText('No projects yet')).toHaveCount(0)
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('No projects yet')).toBeVisible()
  expect(reads).toBe(4)
})

test('a 401 while loading projects returns the owner to sign-in', async ({ page }) => {
  const expired = { status: 401, json: { code: 'unauthenticated' } }
  await page.route('/api/projects', async (route) => {
    await page.route('/api/me', (request) => request.fulfill(expired))
    await route.fulfill(expired)
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByText('No projects yet')).toHaveCount(0)
})

test('an invalid deletion marker cannot turn a list into an invitation', async ({ page }) => {
  await page.route('/api/projects', (route) =>
    route.fulfill({
      json: [
        {
          id: 'k3v5x2mq7tbz',
          name: 'Shop',
          allowed_domains: [],
          time_zone: 'UTC',
          description: '',
          has_picture: false,
          delete_at: null,
        },
      ],
    }),
  )
  await page.goto('/')
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByText('No projects yet')).toHaveCount(0)
})

test('signing in again with the same email never reuses the fresh list', async ({ page }) => {
  const email = 'owner@example.org'
  await page.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await page.route('/api/login', (route) => route.fulfill({ json: { email } }))
  let reads = 0
  await page.route('/api/projects', (route) => {
    reads++
    return route.fulfill({ json: [] })
  })
  await page.goto('/')
  await expect(page.getByText('No projects yet')).toBeVisible()
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(' keep spaces ')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('No projects yet')).toBeVisible()
  expect(reads).toBe(2)
})

for (const [value, delay] of [
  ['5', 5000],
  ['Fri, 01 Jan 2027 00:00:04 GMT', 4000],
  ['Thu, 31 Dec 2026 23:59:59 GMT', 1000],
  ['2030-01-01', 1000],
  ['0', 1000],
  ['', 1000],
] as const) {
  test(`projects recover automatically after 503 with Retry-After "${value}"`, async ({ page }) => {
    await pauseClock(page)
    let reads = 0
    await page.route('/api/projects', (route) => {
      reads++
      if (reads === 1)
        return route.fulfill({ status: 503, headers: value ? { 'Retry-After': value } : {} })
      return route.fulfill({ json: [] })
    })
    const failed = page.waitForEvent('requestfinished', (r) => r.url().endsWith('/api/projects'))
    await page.goto('/')
    await failed
    await expect(page.getByRole('status')).toHaveText('Loading…')
    await page.clock.runFor(delay - 1)
    await expect(page.getByRole('status')).toHaveText('Loading…')
    expect(reads).toBe(1)
    await page.clock.fastForward(1)
    await expect(page.getByText('No projects yet')).toBeVisible()
    expect(reads).toBe(2)
  })
}

test('an interrupted project read waits for the network and recovers automatically', async ({
  page,
  context,
}) => {
  await pauseClock(page)
  let reads = 0
  await page.route('/api/projects', async (route) => {
    reads++
    if (reads === 1) {
      await context.setOffline(true)
      await route.abort()
    } else await route.fulfill({ json: [] })
  })
  const failed = page.waitForEvent('requestfailed', (r) => r.url().endsWith('/api/projects'))
  await page.goto('/')
  await failed
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false)
  await page.clock.fastForward(60000)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('No projects yet')).toHaveCount(0)
  expect(reads).toBe(1)
  await context.setOffline(false)
  await expect(page.getByText('No projects yet')).toBeVisible()
  expect(reads).toBe(2)
})

for (const width of [320, 1280]) {
  test(`a failed background refresh marks the previous list as out of date at ${String(width)}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 568 })
    await pauseClock(page)
    let reads = 0
    await page.route('/api/projects', (route) => {
      reads++
      if (reads === 2) return route.fulfill({ status: 500 })
      return route.fulfill({
        json: [
          {
            id: 'k3v5x2mq7tbz',
            name: reads === 1 ? 'Shop' : 'Store',
            allowed_domains: [],
            time_zone: 'UTC',
            description: '',
            has_picture: false,
          },
        ],
      })
    })
    await page.goto('/')
    const project = page.getByRole('listitem').getByRole('heading')
    await expect(project).toHaveText('Shop')
    await context.setOffline(true)
    await page.clock.fastForward(61000)
    await context.setOffline(false)
    await expect(page.getByRole('alert')).toContainText('This list may be out of date.')
    await expect(project).toHaveText('Shop')
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(project).toHaveText('Store')
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(reads).toBe(3)
  })
}

for (const failure of ['timeout', 'forbidden', 'invalid data'] as const) {
  test(`project reads require manual retry after ${failure}`, async ({ page, context }) => {
    await pauseClock(page)
    let reads = 0
    await page.route('/api/projects', (route) => {
      reads++
      if (reads > 1) return route.fulfill({ json: [] })
      if (failure === 'timeout') return
      if (failure === 'forbidden') return route.fulfill({ status: 403 })
      return route.fulfill({ json: [{}] })
    })
    await page.goto('/')
    await expect.poll(() => reads).toBe(1)
    if (failure === 'timeout') {
      await page.clock.fastForward(15000)
      await expect(page.getByRole('alert')).toHaveText('The request timed out.')
    }
    await expect(page.getByRole('alert')).toBeVisible()
    await context.setOffline(true)
    await context.setOffline(false)
    await page.clock.fastForward(60000)
    await expect(page.getByText('No projects yet')).toHaveCount(0)
    expect(reads).toBe(1)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByText('No projects yet')).toBeVisible()
    expect(reads).toBe(2)
  })
}
