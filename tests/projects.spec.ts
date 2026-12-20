import { expect, test } from '@playwright/test'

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

for (const [failure, message] of [
  ['offline', 'You’re offline.'],
  ['disconnect', 'Could not reach the server.'],
  ['server', 'The server could not complete the request.'],
  ['unexpected', 'The server could not complete the request.'],
] as const) {
  test(`project list retries after ${failure} without showing an invitation`, async ({
    page,
    context,
  }) => {
    await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
    await page.route(
      '/api/projects',
      async (route) => {
        if (failure === 'offline') await context.setOffline(true)
        if (failure === 'server') await route.fulfill({ status: 503, body: 'Unavailable' })
        else if (failure === 'unexpected') await route.fulfill({ json: [{}] })
        else await route.abort()
      },
      { times: 1 },
    )
    await page.goto('/')
    await expect(page.getByRole('alert')).toHaveText(message)
    await expect(page.getByText('No projects yet')).toHaveCount(0)
    await context.setOffline(false)
    await page.getByRole('button', { name: 'Try again' }).click()
    await expect(page.getByText('No projects yet')).toBeVisible()
  })
}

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
  await page.getByRole('button', { name: 'Sign out' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(' keep spaces ')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('No projects yet')).toBeVisible()
  expect(reads).toBe(2)
})
