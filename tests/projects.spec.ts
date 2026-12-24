import { mockTrackingHistory } from './tracking-history'
import { expect, test, type Page } from '@playwright/test'

test.beforeEach(mockTrackingHistory)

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
  await expect(rows.first()).toContainText(project.id)
  const search = page.getByRole('searchbox')
  await search.fill('SHOP.EXAMPLE')
  await expect(rows).toHaveCount(1)
  await search.fill('removed')
  await expect(page.getByText('No matching projects')).toBeVisible()
  await search.fill('shop')
  await expect(rows).toHaveCount(2)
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
  await page.getByRole('button', { name: 'Log out' }).click()
  await page.getByRole('button', { name: 'Log out' }).click()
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
    await page.goto('/projects')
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

const orchard = {
  id: 'z3v5x2mq7tbz',
  name: 'Orchard',
  description: 'Fresh fruit',
  allowed_domains: ['orchard.example'],
  time_zone: 'Europe/Kyiv',
  has_picture: false,
}
const settings = '/projects/z3v5x2mq7tbz/settings'

test('a keyboard user opens settings by ID and returns to All projects', async ({ page }) => {
  await page.route('/api/projects', (route) => route.fulfill({ json: [orchard] }))
  await page.route('/api/projects/z3v5x2mq7tbz', (route) =>
    route.fulfill({ json: { ...orchard, name: 'New orchard' } }),
  )
  await page.goto('/projects')
  const link = page.getByRole('link', { name: /Orchard/ })
  await expect(link).toBeVisible()
  await link.press('Enter')
  await expect(page).toHaveURL(settings)
  await expect(page.getByRole('heading', { name: 'New orchard' })).toBeVisible()
  await expect(page.getByLabel('Description')).toHaveValue('Fresh fruit')
  await page.getByRole('button', { name: 'All projects' }).click()
  await expect(page).toHaveURL('/projects')
  await expect(link).toBeVisible()
})

test('only a confirmed missing project shows not found, and trash shows its deadline', async ({
  page,
}) => {
  await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
  let reads = 0
  await page.route('/api/projects/z3v5x2mq7tbz', (route) => {
    reads++
    if (reads === 1) return route.fulfill({ status: 500 })
    if (reads === 2)
      return route.fulfill({ json: { ...orchard, delete_at: '2028-12-27T09:30:00Z' } })
    return route.fulfill({ status: 404, json: { code: 'project_not_found' } })
  })
  await page.goto(settings)
  await expect(page.getByRole('alert')).toHaveText('The server could not complete the request.')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('This project is in Trash')).toBeVisible()
  await expect(page.locator('time')).toHaveAttribute('datetime', '2028-12-27T09:30:00Z')
  await expect(page.getByText('Fresh fruit')).toHaveCount(0)
  await page.reload()
  await expect(page.getByText('Project not found')).toBeVisible()
  await page.getByRole('link', { name: 'Go to projects' }).click()
  await expect(page).toHaveURL('/projects')
})

test('landing opens the only active project, then restores a valid choice across tabs', async ({
  page,
  context,
}) => {
  const other = { ...orchard, id: 'a3v5x2mq7tbz', name: 'Garden' }
  let list = [orchard]
  await context.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await context.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await context.route('/api/projects', (route) => route.fulfill({ json: list }))
  await context.route('/api/projects/*', (route) =>
    route.fulfill({ json: route.request().url().endsWith(other.id) ? other : orchard }),
  )
  await page.goto('/')
  await expect(page).toHaveURL(settings)
  await expect(page.getByRole('heading', { name: 'Orchard' })).toBeVisible()
  list = [other, orchard]
  const tab = await context.newPage()
  await tab.goto('/')
  await expect(tab).toHaveURL(settings)
  await tab.goto('/projects/a3v5x2mq7tbz/settings')
  await expect(tab.getByRole('heading', { name: 'Garden' })).toBeVisible()
  await expect(page).toHaveURL(settings)
  await page.goto('/')
  await expect(page).toHaveURL('/projects/a3v5x2mq7tbz/settings')
  list = [orchard, { ...other, id: 'q3v5x2mq7tbz' }]
  await page.goto('/')
  await expect(page).toHaveURL(settings)
  await expect(page.getByRole('heading', { name: 'Orchard' })).toBeVisible()
  list = [other, { ...other, id: 'q3v5x2mq7tbz' }]
  await page.goto('/')
  await expect(page).toHaveURL('/projects')
  await expect(page.getByRole('listitem')).toHaveCount(2)
})

test('a fresh login forgets the last choice but honors a settings bookmark', async ({ page }) => {
  const email = 'owner@example.org'
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: [orchard, { ...orchard, id: 'a3v5x2mq7tbz' }] }),
  )
  await page.route('/api/projects/z3v5x2mq7tbz', (route) => route.fulfill({ json: orchard }))
  await page.route('/api/login', (route) => route.fulfill({ json: { email } }))
  await page.goto(settings)
  await expect(page.getByRole('heading', { name: 'Orchard' })).toBeVisible()
  for (const path of ['/', settings]) {
    await page.route(
      '/api/me',
      (route) => route.fulfill({ status: 401, json: { code: 'unauthenticated' } }),
      { times: 1 },
    )
    await page.goto(path)
    await page.getByLabel('Email').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(' keep spaces ')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect(page).toHaveURL(path === '/' ? '/projects' : settings)
    if (path === '/') {
      await page.getByRole('button', { name: 'Switch project' }).click()
      const palette = page.getByRole('dialog', { name: 'Switch project' })
      await expect(palette).toBeVisible()
      await expect(palette.getByText('Recent projects')).toHaveCount(0)
      await page.keyboard.press('Escape')
    }
  }
})

test('settings stay fresh for five minutes and never show another project or an expired response', async ({
  page,
}) => {
  await page.clock.setFixedTime(now)
  await page.setViewportSize({ width: 320, height: 640 })
  const garden = { ...orchard, id: 'a3v5x2mq7tbz', name: 'G'.repeat(100) }
  const release = Promise.withResolvers<undefined>()
  const first = Promise.withResolvers<undefined>()
  let reads = 0
  let lists = 0
  await page.route('/api/projects', (route) => {
    lists++
    return route.fulfill({ json: [orchard, garden] })
  })
  await page.route('/api/projects/z3v5x2mq7tbz', async (route) => {
    reads++
    await (reads > 1 ? release.promise : first.promise)
    await route.fulfill({ json: reads === 1 ? orchard : { ...orchard, name: 'Updated' } })
  })
  await page.route('/api/projects/a3v5x2mq7tbz', (route) => route.fulfill({ json: garden }))
  await page.goto('/projects')
  await page.getByRole('link', { name: /Orchard/ }).click()
  const height = () => page.evaluate(() => document.documentElement.scrollHeight)
  await expect(page.getByRole('status')).toHaveText('Loading…')
  const firstHeight = await height()
  const history = Promise.withResolvers<undefined>()
  await page.route('**/tracking-status', async (route) => {
    await history.promise
    await route.fallback()
  })
  first.resolve(undefined)
  const home = async () => {
    await page.getByRole('button', { name: 'Expand sidebar' }).click()
    await page.getByRole('button', { name: 'All projects' }).click()
    await expect(page).toHaveURL('/projects')
    await expect(page.getByRole('searchbox')).toBeVisible()
  }
  await expect(page.getByRole('heading', { name: 'Orchard', exact: true })).toBeVisible()
  await expect(page.getByText('Start collecting pageviews')).toHaveCount(0)
  expect(Math.abs((await height()) - firstHeight)).toBeLessThan(120)
  history.resolve(undefined)
  await expect(page.getByText('Start collecting pageviews')).toBeVisible()
  expect(Math.abs((await height()) - firstHeight)).toBeLessThan(120)
  await page.clock.setFixedTime(new Date(now.getTime() + 299999))
  await home()
  await page.getByRole('link', { name: /Orchard/ }).click()
  await expect(page.getByRole('heading', { name: 'Orchard', exact: true })).toBeVisible()
  expect(reads).toBe(1)
  await home()
  await page.getByRole('link', { name: /GGG/ }).click()
  await expect(page.getByRole('heading', { name: garden.name })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.clock.setFixedTime(new Date(now.getTime() + 300001))
  await home()
  await page.getByRole('link', { name: /Orchard/ }).click()
  await expect(page.getByRole('status')).toHaveText('Loading…')
  await expect(page.getByRole('heading', { name: garden.name })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Orchard', exact: true })).toHaveCount(0)
  const loadingHeight = await height()
  release.resolve(undefined)
  await expect(page.getByRole('heading', { name: 'Updated', exact: true })).toBeVisible()
  expect(Math.abs((await height()) - loadingHeight)).toBeLessThan(120)
  expect(lists).toBe(2)
})
