import { expect, test, type Page, type Route } from '@playwright/test'

test.use({ locale: 'uk-UA', timezoneId: 'Europe/Paris' })

const project = {
  id: 'z3v5x2mq7tbz',
  name: 'Saved',
  description: 'Server description',
  allowed_domains: ['example.org'],
  time_zone: 'UTC',
  has_picture: false,
}

async function openForm(page: Page, post: (route: Route) => Promise<void>) {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  let reads = 0
  await page.route('/api/projects', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: reads++ ? [project] : [] })
      : post(route),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(page.getByLabel('Project name')).toBeVisible()
}

test('cancel discards the draft, then confirmation and the refreshed list show server data', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const writes: unknown[] = []
  await openForm(page, async (route) => {
    writes.push(route.request().postDataJSON())
    await route.fulfill({ status: 201, json: project })
  })
  const name = page.getByLabel('Project name')
  await name.fill('Discard')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(name).toHaveValue('')
  await expect(page.getByLabel('Time zone')).toHaveValue('Europe/Paris')
  await name.fill('Shop')
  await name.press('Enter')
  await expect(page.getByRole('heading', { name: 'Project created' })).toBeVisible()
  await expect(page.getByText('Saved')).toBeVisible()
  await expect(page.getByText('Server description')).toBeVisible()
  await expect(page.getByText('example.org', { exact: true })).toBeVisible()
  await expect(page.getByText('UTC')).toBeVisible()
  await page.getByRole('button', { name: 'View projects' }).click()
  await expect(page.getByRole('listitem')).toContainText('Saved')
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible()
  await name.fill('Second')
  await page.getByLabel('Allowed domains').fill('   ')
  await page.getByLabel('Time zone').selectOption('UTC')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByText('Project created')).toBeVisible()
  expect(writes).toEqual([
    { name: 'Shop', description: '', allowed_domains: [], time_zone: 'Europe/Paris' },
    { name: 'Second', description: '', allowed_domains: [], time_zone: 'UTC' },
  ])
})

test('limits count Unicode code points and distinct host names before submitting', async ({
  page,
}) => {
  const writes: unknown[] = []
  await openForm(page, async (route) => {
    writes.push(route.request().postDataJSON())
    await route.fulfill({ status: 201, json: project })
  })
  const submit = page.getByRole('button', { name: 'Create project' })
  const name = page.getByLabel('Project name')
  const domains = page.getByLabel('Allowed domains')
  const hosts = Array.from({ length: 20 }, (_, i) => 'shop' + String(i) + '.org')
  await name.fill('🐇'.repeat(101))
  await submit.click()
  await expect(name).toBeFocused()
  await name.fill('🐇'.repeat(100))
  await page.getByText('Add a description').click()
  const description = page.getByLabel('Description')
  await description.fill('🐇'.repeat(501))
  await submit.click()
  await expect(description).toBeFocused()
  await description.fill('🐇'.repeat(500))
  for (const value of [
    ', ,',
    'site.org,,other.org',
    'https://site.org',
    'site.org:80',
    'site.org/path',
    hosts.join(',') + ',extra.org',
  ]) {
    await domains.fill(value)
    await submit.click()
    await expect(domains).toBeFocused()
    await expect(page.getByRole('alert')).toContainText(value.includes('extra') ? '20' : 'host')
  }
  await domains.fill(hosts.join(', ') + ', SHOP0.ORG')
  await submit.click()
  await expect(page.getByText('Project created')).toBeVisible()
  expect(writes).toEqual([
    {
      name: '🐇'.repeat(100),
      description: '🐇'.repeat(500),
      allowed_domains: hosts,
      time_zone: 'Europe/Paris',
    },
  ])
})

test('each server validation error reveals and focuses its field without clearing the draft', async ({
  page,
}) => {
  let code = ''
  await openForm(page, (route) => route.fulfill({ status: 400, json: { code } }))
  await page.getByLabel('Project name').fill('Draft')
  for (const [failure, label, message] of [
    ['invalid_description', 'Description', '500'],
    ['invalid_name', 'Project name', '100'],
    ['invalid_time_zone', 'Time zone', 'time zone'],
    ['invalid_domain', 'Allowed domains', 'host'],
    ['too_many_domains', 'Allowed domains', '20'],
  ] as const) {
    code = failure
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page.getByLabel(label)).toBeFocused()
    await expect(page.getByRole('alert')).toContainText(message)
    await expect(page.getByLabel('Project name')).toHaveValue('Draft')
  }
})

test('offline submission is never queued and a lost response offers only a list check', async ({
  page,
  context,
}) => {
  let writes = 0
  const release = Promise.withResolvers<undefined>()
  await openForm(page, async (route) => {
    writes++
    await release.promise
    await route.abort()
  })
  await page.getByLabel('Project name').fill('Saved')
  const submit = page.getByRole('button', { name: 'Create project' })
  await context.setOffline(true)
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('You’re offline.')
  await expect(page.getByRole('alert')).toBeFocused()
  await context.setOffline(false)
  await expect(submit).toBeEnabled()
  expect(writes).toBe(0)
  await submit.dblclick()
  await expect(submit).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled()
  release.resolve(undefined)
  await expect(page.getByRole('alert')).toContainText('Check')
  await expect(page.getByRole('alert')).toBeFocused()
  await page.getByRole('button', { name: 'View projects' }).click()
  await expect(page.getByRole('listitem')).toContainText('Saved')
  await expect(page.getByText('Project created')).toHaveCount(0)
  expect(writes).toBe(1)
})

test('an expired session on create returns to login', async ({ page }) => {
  const expired = { status: 401, json: { code: 'unauthenticated' } }
  await openForm(page, async (route) => {
    await page.route('/api/me', (request) => request.fulfill(expired))
    await route.fulfill(expired)
  })
  await page.getByLabel('Project name').fill('Draft')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
})

test.describe('small touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 }, colorScheme: 'dark' })
  test('the expanded form fits and controls have room for touch', async ({ page }) => {
    await openForm(page, (route) => route.abort())
    await page.getByText('Add a description').tap()
    await page.getByLabel('Description').fill('x'.repeat(500))
    await expect(page.getByLabel('Description')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    for (const target of await page
      .locator('form :is(input,select,textarea,summary,button)')
      .all()) {
      const box = await target.boundingBox()
      expect(box?.width).toBeGreaterThanOrEqual(44)
      expect(box?.height).toBeGreaterThanOrEqual(44)
    }
    await page.getByRole('button', { name: 'Cancel' }).tap()
    await expect(page.getByText('No projects yet')).toBeVisible()
  })
})
