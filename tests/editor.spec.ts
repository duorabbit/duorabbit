import { setHidden } from './visibility'
import { mockTrackingHistory } from './tracking-history'
import { exerciseDomains } from './domain-controls'
import { watchZoneMotion } from './zone-motion'
import { expect, test } from '@playwright/test'

test.beforeEach(mockTrackingHistory)

const project = {
  id: 'z3v5x2mq7tbz',
  name: 'Orchard',
  description: 'Trees',
  time_zone: 'Europe/Kyiv',
  allowed_domains: ['example.org'],
  has_picture: false,
}
const endpoint = '/api/projects/' + project.id
const path = '/projects/' + project.id + '/settings'
test.beforeEach(async ({ page }) => {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: [project] }))
  await page.route(endpoint, (route) => route.fulfill({ json: project }))
})
test('General checks controls before trimming and counts Unicode characters', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(path)
  const name = page.getByLabel('Project name')
  await expect(name).toHaveValue('Orchard')
  await name.fill('Orchard\t')
  const save = page.getByRole('button', { name: 'Save changes' })
  const tabs = page.getByRole('navigation', { name: 'Navigation' })
  await expect(tabs).toBeVisible()
  await expect(save).toBeInViewport({ ratio: 1 })
  const top = await tabs.evaluate((el) => el.getBoundingClientRect().top)
  for (const action of [save, page.getByRole('button', { name: 'Discard' })]) {
    expect(await action.evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
      top,
    )
  }
  await save.click()
  await expect(name).toBeFocused()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await name.fill('🐇'.repeat(100))
  const description = page.getByLabel('Description')
  await description.fill('a'.repeat(501))
  await save.click()
  await expect(description).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(description).toHaveValue('Trees')
  await expect(save).toHaveCount(0)
})
test('a fresh comparison protects concurrent changes and an explicit overwrite keeps Tracking', async ({
  page,
}) => {
  let current = { ...project }
  const writes: unknown[] = []
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'PUT') {
      writes.push(route.request().postDataJSON())
      current = { ...current, name: 'Pear', description: '🐇'.repeat(500) }
    }
    return route.fulfill({ json: current })
  })
  await page.goto(path)
  await page.getByLabel('Project name').fill(' Pear ')
  await page.getByLabel('Description').fill('  ' + '🐇'.repeat(500) + '  ')
  current = { ...current, time_zone: 'UTC' }
  await page.keyboard.press('Control+s')
  await expect(page.getByText('Reload latest')).toBeVisible()
  expect(writes).toEqual([])
  await page.getByRole('button', { name: 'Overwrite' }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Pear')
  expect(writes).toEqual([
    {
      name: 'Pear',
      description: '🐇'.repeat(500),
      time_zone: 'UTC',
      allowed_domains: ['example.org'],
    },
  ])
})
test('Appearance keeps the draft and Back waits for a confirmed save', async ({ page }) => {
  await page.goto('/projects')
  await page.getByRole('link', { name: /Orchard/ }).click()
  const name = page.getByLabel('Project name')
  await name.fill('Pear')
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(name).toHaveValue('Pear')
  await page.getByRole('button', { name: 'All projects' }).click()
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog).toBeVisible()
  await dialog.getByText('Cancel').click()
  await expect(name).toHaveValue('Pear')
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: route.request().method() === 'PUT' ? { ...project, name: 'Pear' } : project,
    }),
  )
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: [{ ...project, name: 'Pear' }] }),
  )
  await page.getByRole('button', { name: 'All projects' }).click()
  await dialog.getByText('Save changes').click()
  await expect(page).toHaveURL('/projects')
  await expect(page.getByRole('link', { name: /Pear/ })).toBeVisible()
  await page.getByRole('link', { name: /Pear/ }).click()
  await name.fill('Grape')
  await page.goBack()
  await expect(dialog).toBeVisible()
  await dialog.getByText('Discard').click()
  await expect(page).toHaveURL('/projects')
})

test('offline editing and a lost response never queue or repeat the write', async ({
  page,
  context,
}) => {
  let writes = 0
  let checks = 0
  const release = Promise.withResolvers<undefined>()
  await page.route(endpoint, async (route) => {
    if (route.request().method() === 'PUT') {
      writes++
      await release.promise
      return route.abort()
    }
    if (writes) checks++
    return route.fulfill({ json: checks > 1 ? { ...project, description: '' } : project })
  })
  await page.goto(path)
  const field = page.getByLabel('Description')
  await expect(field).toHaveValue('Trees')
  await context.setOffline(true)
  await field.fill('')
  const save = page.getByRole('button', { name: 'Save changes' })
  await expect(save).toBeDisabled()
  await expect(save).toHaveAttribute('aria-busy', 'false')
  await context.setOffline(false)
  await expect(save).toBeEnabled()
  expect(writes).toBe(0)
  await save.dblclick()
  await expect.poll(() => writes).toBe(1)
  await expect(save).toHaveAttribute('aria-busy', 'true')
  await expect(save).toBeDisabled()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+s')
  release.resolve(undefined)
  await expect(page.getByText('Check again')).toBeVisible()
  expect(checks).toBe(1)
  await page.getByText('Check again').click()
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
  expect(writes).toBe(1)
  expect(checks).toBe(2)
})

test('another tab refreshes the project without replacing a draft', async ({ page, context }) => {
  const tab = await context.newPage()
  let current = project
  await tab.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await tab.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await tab.route('/api/projects', (route) => route.fulfill({ json: [current] }))
  for (const browser of [page, tab]) {
    await browser.route(endpoint, (route) => {
      if (route.request().method() === 'PUT')
        current = { ...project, name: current.name === 'Pear' ? 'Cherry' : 'Pear' }
      return route.fulfill({ json: current })
    })
    await browser.goto(path)
    await expect(browser.getByLabel('Project name')).toHaveValue('Orchard')
  }
  await page.getByLabel('Project name').fill('Apple')
  await tab.getByLabel('Project name').fill('Pear')
  await tab.getByRole('button', { name: 'Save changes' }).click()
  await expect(tab.getByRole('heading', { name: 'Pear' })).toBeVisible()
  await expect(page.getByText('Reload latest')).toBeVisible()
  await expect(page.getByLabel('Project name')).toHaveValue('Apple')
  await page.getByText('Reload latest').click()
  await expect(page.getByLabel('Project name')).toHaveValue('Pear')

  const release = Promise.withResolvers<undefined>()
  await page.route(endpoint, async (route) => {
    await release.promise
    await route.fulfill({ json: current })
  })
  const refresh = page.waitForRequest(endpoint)
  await tab.getByLabel('Project name').fill('Cherry')
  await tab.getByRole('button', { name: 'Save changes' }).click()
  await refresh
  await expect(page.getByLabel('Project name')).toHaveValue('Pear')
  release.resolve(undefined)
  await expect(page.getByLabel('Project name')).toHaveValue('Cherry')
})

test('a masked logout prompt cannot save or survive session loss', async ({ page }) => {
  await page.route(statusPath, (route) => route.fulfill({ json: recorded }))
  let writes = 0
  await page.route('/api/logout', (route) => {
    writes++
    return route.fulfill({ status: 204 })
  })
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'PUT') writes++
    return route.fulfill({ json: project })
  })
  await page.goto(path)
  await expect(page.getByText(recorded.last_pageview.host)).toBeVisible()
  await page.getByLabel('Project name').fill('Private draft')
  await page.getByRole('button', { name: 'Profile' }).click()
  for (let step = 0; step < 2; step++) await page.getByRole('button', { name: 'Log out' }).click()
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog).toBeVisible()
  const ready = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await ready.promise
    await route.fulfill({ status: 401, json: { code: 'unauthenticated' } })
  })
  for (const hidden of [true, false]) {
    await page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
    await expect(dialog).toHaveCount(0)
  }
  await page.keyboard.press('Control+s')
  ready.resolve(undefined)
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByLabel('Project name')).toHaveCount(0)
  await expect(page.getByText(recorded.last_pageview.host)).toHaveCount(0)
  expect(writes).toBe(0)
})

test('a rejected field keeps the draft and focuses the server error', async ({ page }) => {
  await page.route(endpoint, (route) =>
    route.request().method() === 'PUT'
      ? route.fulfill({ status: 400, json: { code: 'invalid_description' } })
      : route.fulfill({ json: project }),
  )
  await page.goto(path)
  const description = page.getByLabel('Description')
  await description.fill('Still here')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(description).toHaveAttribute('aria-invalid', 'true')
  await expect(description).toBeFocused()
  await expect(description).toHaveValue('Still here')
})

for (const removed of [true, false]) {
  test(`preflight blocks writes to a ${removed ? 'missing' : 'trashed'} project`, async ({
    page,
  }) => {
    await page.goto(path)
    await page.getByLabel('Project name').fill('Pear')
    let writes = 0
    await page.route(endpoint, (route) => {
      if (route.request().method() === 'PUT') writes++
      return removed
        ? route.fulfill({ status: 404, json: { code: 'project_not_found' } })
        : route.fulfill({ json: { ...project, delete_at: '2027-01-01T00:00:00Z' } })
    })
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(
      page.getByRole('heading', {
        name: removed ? 'Project not found' : 'This project is in Trash',
      }),
    ).toBeVisible()
    await page.keyboard.press('Control+s')
    expect(writes).toBe(0)
  })
}

test('switching project IDs waits for discard and never transfers a draft', async ({ page }) => {
  const other = { ...project, id: 'a3v5x2mq7tbz', name: 'Garden' }
  await page.route('/api/projects', (route) => route.fulfill({ json: [project, other] }))
  await page.route('/api/projects/' + other.id, (route) => route.fulfill({ json: other }))
  await page.route(statusPath, (route) => route.fulfill({ json: recorded }))
  await page.goto(path)
  await expect(page.getByText(recorded.last_pageview.host)).toBeVisible()
  const name = page.getByLabel('Project name')
  const tag = page.getByRole('region', { name: 'Tracking script' }).getByRole('code')
  await expect(tag).toContainText(`data-project="${project.id}"`)
  await name.fill('Private')
  await page.getByRole('button', { name: /Switch project/ }).click()
  const search = page.getByRole('searchbox')
  await search.fill('Garden')
  await search.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog).toBeVisible()
  await expect(page).toHaveURL(path)
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await expect(page).toHaveURL('/projects/' + other.id + '/settings')
  await expect(name).toHaveValue('Garden')
  await expect(tag).toContainText(`data-project="${other.id}"`)
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
  await expect(page.getByText(recorded.last_pageview.host)).toHaveCount(0)
  await expect(page.getByText('Start collecting pageviews')).toBeVisible()
})

test('invalid changes cancel departure and focus the first field', async ({ page }) => {
  await page.goto(path)
  const name = page.getByLabel('Project name')
  await name.fill(' ')
  await page.getByRole('button', { name: 'All projects' }).click()
  await page.getByRole('dialog').getByText('Save changes').click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(name).toBeFocused()
  await expect(page).toHaveURL(path)
})

test('Tracking finds summer offsets and explicitly opens a restricted project', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-07-01T12:00:00Z'))
  let reads = 0
  await page.route(statusPath, (route) => {
    reads++
    return route.fulfill({ json: recorded })
  })
  const writes: unknown[] = []
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'PUT') {
      writes.push(route.request().postDataJSON())
      return route.fulfill({
        json: { ...project, time_zone: 'America/New_York', allowed_domains: [] },
      })
    }
    return route.fulfill({ json: project })
  })
  await page.goto(path)
  const zone = page.getByLabel('Time zone', { exact: true })
  await expect(page.locator('time')).toContainText('Europe/Kyiv')
  await zone.click()
  const filter = page.getByRole('combobox', { name: 'Find a time zone' })
  await expect(filter).toBeFocused()
  await filter.fill('new york')
  const option = page.getByRole('option', { name: /America\/New_York/ })
  await expect(option).toContainText('UTC-04:00')
  await filter.fill('-04:00')
  await option.click()
  await expect(zone).toBeFocused()
  await expect(zone).toContainText('America/New_York')
  await expect(zone).toContainText('UTC-04:00')
  expect(reads).toBe(1)
  await page.getByLabel('Allow all domains').check()
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
  expect(writes).toEqual([
    { name: 'Orchard', description: 'Trees', time_zone: 'America/New_York', allowed_domains: [] },
  ])
  await expect(page.locator('time')).toContainText('4:54:50 PM America/New_York')
  expect(reads).toBe(2)
})

test('restricted domains stay restricted after removal and normalize pasted sites', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const writes: string[] = []
  await page.route(endpoint, (route) => {
    if (route.request().method() !== 'GET') writes.push(route.request().method())
    return route.fallback()
  })
  await page.goto(path)
  const input = page.getByLabel('Add domains')
  await input.press('Backspace')
  const save = page.getByRole('button', { name: 'Save changes' })
  await save.click()
  await expect(input).toBeFocused()
  await expect(page.getByLabel('Restrict to specific domains')).toBeChecked()
  await input.evaluate((el) => {
    const clipboardData = new DataTransfer()
    clipboardData.setData('text/plain', 'https://BÜCHER.de/a, localhost\n127.0.0.1 localhost')
    el.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
    )
  })
  await expect(page.getByText('xn--bcher-kva.de', { exact: true })).toBeVisible()
  await expect(page.getByText('3 / 20')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('already')
  for (const host of [
    'https://example.com:443',
    '*.example.org',
    'foo.',
    'a-.org',
    '-a.org',
    'a..org',
    'a'.repeat(64),
  ]) {
    await input.fill(host)
    await input.press('Enter')
    await expect(input).toHaveAttribute('aria-invalid', 'true')
    await expect(page.getByText('3 / 20')).toBeVisible()
  }
  await input.fill(Array.from({ length: 17 }, (_, i) => 'site' + String(i) + '.org').join(','))
  await input.press(',')
  await expect(page.getByText('20 / 20')).toBeVisible()
  await input.fill('extra.org')
  await input.press('Enter')
  await expect(page.getByRole('alert')).toContainText('20 distinct')
  await input.press('Control+s')
  await expect(input).toHaveValue('extra.org')
  expect(writes).toEqual([])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByRole('button', { name: 'Remove example.org' })).toBeVisible()
})

test('Tracking preserves an unknown server zone and focuses rejected fields', async ({ page }) => {
  const saved = { ...project, time_zone: 'Future/City' }
  const writes: unknown[] = []
  await page.route(endpoint, (route) => {
    if (route.request().method() !== 'PUT') return route.fulfill({ json: saved })
    writes.push(route.request().postDataJSON())
    return route.fulfill({
      status: 400,
      json: { code: writes.length === 1 ? 'invalid_time_zone' : 'invalid_domain' },
    })
  })
  await page.goto(path)
  const zone = page.getByLabel('Time zone', { exact: true })
  await expect(zone).toHaveText(saved.time_zone)
  await page.getByLabel('Add domains').fill('https://shop.Example.org/products')
  const save = page.getByRole('button', { name: 'Save changes' })
  await save.click()
  await expect(zone).toBeFocused()
  expect(writes).toEqual([
    {
      name: 'Orchard',
      description: 'Trees',
      time_zone: saved.time_zone,
      allowed_domains: ['example.org', 'shop.example.org'],
    },
  ])
  await zone.click()
  await expect(page.getByRole('option', { selected: true })).toHaveText(saved.time_zone)
  await page.getByRole('option', { name: /^UTC / }).click()
  await save.click()
  await expect(page.getByLabel('Add domains')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Remove shop.example.org' })).toBeVisible()
})

test('winter offset search supports short UTC notation in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.clock.setFixedTime(new Date('2026-01-01T12:00:00Z'))
  await page.goto(path)
  const zone = page.getByLabel('Time zone', { exact: true })
  const fades = await watchZoneMotion(zone)
  await zone.press('Enter')
  const search = page.getByRole('combobox', { name: 'Find a time zone' })
  await search.fill('UTC-5')
  await expect(page.getByRole('option', { name: /America\/New_York/ })).toContainText('UTC-05:00')
  await search.fill('UTC+02:00')
  await expect(page.getByRole('option', { selected: true })).toContainText('Europe/Kyiv')
  await search.fill('+02')
  await expect(page.getByRole('option', { selected: true })).toContainText('Europe/Kyiv')
  await search.fill('nowhere')
  await expect(page.getByRole('status')).toHaveText('No matching time zones.')
  await search.press('Enter')
  await expect(search).toBeFocused()
  await search.clear()
  await expect(page.getByRole('option', { selected: true })).toBeVisible()
  await search.press('ArrowDown')
  const utc = page.getByRole('option', { name: /^UTC / })
  await expect(search).toHaveAttribute(
    'aria-activedescendant',
    (await utc.getAttribute('id')) ?? '',
  )
  await search.press('Escape')
  await expect(zone).toBeFocused()
  await expect(zone).toContainText('Europe/Kyiv')
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
  expect(await fades()).toBe(0)
  await zone.press('Enter')
  await search.fill('AMERICA/new_YORK')
  await search.press('Enter')
  await expect(zone).toContainText('America/New_York')
  await expect(zone).toContainText('UTC-05:00')
  await expect(zone).toBeFocused()
  await expect.poll(fades).toBe(1)
  await zone.press('Enter')
  await search.press('Enter')
  await expect(zone).toBeFocused()
  await expect.poll(fades).toBe(1)
})

test('the active time zone scrolls above the phone keyboard without changing the draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(path)
  const zone = page.getByLabel('Time zone', { exact: true })
  await zone.click()
  const search = page.getByRole('combobox', { name: 'Find a time zone' })
  await expect(search).toBeFocused()
  await page.evaluate(() => {
    const viewport = window.visualViewport
    if (!viewport) throw new Error('Missing visual viewport')
    Object.defineProperty(viewport, 'height', { value: 260 })
    viewport.dispatchEvent(new Event('resize'))
  })
  await search.press('ArrowUp')
  const last = page.getByRole('option').last()
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect
    .poll(() => last.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(260)
  await expect(search).toBeInViewport({ ratio: 1 })
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(zone).toBeFocused()
  await expect(zone).toContainText('Europe/Kyiv')
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
})

test('domain controls in editor', async ({ page }) => {
  await page.goto(path)
  const remove = page.getByRole('button', { name: 'Remove example.org' })
  await remove.click()
  // Removing the tag can cancel its hover transition while the group collapses.
  await expect(remove).toHaveCount(0)
  await page.getByText('Allow all domains', { exact: true }).click()
  await exerciseDomains(page)
})
test('copy the tracking script with the keyboard without changing a draft', async ({ page }) => {
  await page.addInitScript(() => {
    let clipboard = ''
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText(text: string) {
          clipboard = text
          return Promise.resolve()
        },
        readText: () => Promise.resolve(clipboard),
      },
    })
  })
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(path)
  const name = page.getByLabel('Project name')
  await name.fill('Pear')
  const script = page.getByRole('region', { name: 'Tracking script' })
  const tag = `<script
  defer
  src="${new URL(page.url()).origin}/script.js"
  data-project="z3v5x2mq7tbz"
  referrerpolicy="no-referrer"
></script>`
  await expect(script).toContainText('Orchard')
  expect(await script.getByRole('code').textContent()).toBe(tag)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await script.getByRole('button', { name: 'Copy script' }).press('Enter')
  await expect(script.getByRole('status')).toHaveText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(tag)
  await expect(name).toHaveValue('Pear')
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible()
})
test('the tracking script stays selectable when the clipboard refuses the write', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new DOMException('Denied', 'NotAllowedError')) },
    })
  })
  await page.goto(path)
  const script = page.getByRole('region', { name: 'Tracking script' })
  await script.getByRole('button', { name: 'Copy script' }).click()
  await expect(script.getByRole('status')).toHaveText('Select and copy the script manually.')
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(
    await script.getByRole('code').textContent(),
  )
})
test('warn when visitors may not reach the tracking script', async ({ page, baseURL }) => {
  await page.route('**/*', async (route) => {
    if (route.request().method() !== 'GET') return route.abort()
    const { pathname, search } = new URL(route.request().url())
    if (pathname === '/api/setup') return route.fulfill({ json: { needed: false } })
    if (pathname === '/api/me') return route.fulfill({ json: { email: 'owner@example.org' } })
    if (pathname === '/api/projects') return route.fulfill({ json: [project] })
    if (pathname === endpoint) return route.fulfill({ json: project })
    if (pathname.startsWith('/api/')) return route.abort()
    const response = await route.fetch({ url: new URL(pathname + search, baseURL).href })
    await route.fulfill({ response })
  })
  const script = page.getByRole('region', { name: 'Tracking script' })
  const warning = script.getByText(/Visitors.*HTTPS/)
  for (const origin of [
    'http://analytics.example.org',
    'https://localhost',
    'https://192.168.1.12',
    'https://[fd00::1]',
  ]) {
    await page.goto(origin + path)
    await expect(warning).toBeVisible()
    await expect(script.getByRole('button', { name: 'Copy script' })).toBeEnabled()
  }
  await page.goto('https://analytics.example.org' + path)
  await expect(script).toBeVisible()
  await expect(warning).toHaveCount(0)
  // Leave the simulated origin before removing interception and draining pending prefetches.
  await page.goto('about:blank')
  await page.unrouteAll({ behavior: 'wait' })
})

test('a project without views offers installation without losing a draft', async ({ page }) => {
  await page.goto(path)
  const name = page.getByLabel('Project name')
  await name.fill('Pear')
  await expect(page.getByText('No pageviews recorded yet')).toBeVisible()
  await expect(page.getByText('Start collecting pageviews')).toBeVisible()
  await page.getByRole('button', { name: 'Install tracking script' }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Tracking script' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Copy script' })).toBeVisible()
  await expect(name).toHaveValue('Pear')
})

const recorded = {
  server_time: '2027-06-20T20:59:50.000000Z',
  has_pageviews: true,
  last_pageview: { host: 'orchard.example.org', time: '2027-06-20T20:54:50.000000Z' },
}
const statusPath = endpoint + '/tracking-status'

test('settings hide the last view at project midnight until retention is checked', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-01-01T10:00:00Z') })
  const release = Promise.withResolvers<undefined>()
  let reads = 0
  await page.route(statusPath, async (route) => {
    if (++reads === 1) return route.fulfill({ json: recorded })
    await release.promise
    return route.fulfill({
      json: { server_time: '2027-06-20T21:00:01.000000Z', has_pageviews: true },
    })
  })
  await page.goto(path)
  const script = page.getByRole('region', { name: 'Tracking script' })
  await expect(script).toContainText('orchard.example.org')
  await expect(script).toContainText('5 minutes ago')
  await expect(script.locator('time')).toContainText('11:54:50 PM Europe/Kyiv')
  await page.clock.fastForward(8000)
  expect(reads).toBe(1)
  await page.clock.fastForward(3000)
  await expect(script).not.toContainText('orchard.example.org')
  release.resolve(undefined)
  await expect(script).toContainText('No pageviews remain in the retention period.')
  await expect(script.locator('time')).toHaveCount(0)
  await expect(page.getByText('Start collecting pageviews')).toHaveCount(0)
  await expect(script.getByRole('button', { name: 'Copy script' })).toBeVisible()
  expect(reads).toBe(2)
})

test('returning rechecks retention before displaying history and distinguishes a failed read', async ({
  page,
}) => {
  const release = Promise.withResolvers<undefined>()
  let reads = 0
  await page.route(statusPath, async (route) => {
    if (++reads === 1) return route.fulfill({ json: recorded })
    await release.promise
    if (reads === 2) return route.fulfill({ status: 500 })
    return route.fulfill({ json: { server_time: recorded.server_time, has_pageviews: true } })
  })
  await page.goto(path)
  const script = page.getByRole('region', { name: 'Tracking script' })
  await expect(script).toContainText(recorded.last_pageview.host)
  for (const hidden of [true, false]) {
    await page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  }
  await expect(script).toBeVisible()
  await expect(script).not.toContainText(recorded.last_pageview.host)
  release.resolve(undefined)
  await expect(script.getByRole('alert')).toBeVisible()
  await expect(page.getByText('Start collecting pageviews')).toHaveCount(0)
  await expect(script).not.toContainText('No pageviews')
  await script.getByRole('button', { name: 'Try again' }).click()
  await expect(script).toContainText('No pageviews remain in the retention period.')
  await expect(page.getByText('Start collecting pageviews')).toHaveCount(0)
})

test('verification from settings preserves a draft, resumes after access and forgets expired details', async ({
  page,
}) => {
  await page.clock.install()
  const start = '2027-06-20T10:00:00.123450Z'
  const reads: (string | null)[] = []
  let view: { host: string; time: string } | undefined = { host: 'old.example.org', time: start }
  await page.route(statusPath + '*', (route) => {
    reads.push(new URL(route.request().url()).searchParams.get('since'))
    return route.fulfill({ json: { server_time: start, has_pageviews: true, last_pageview: view } })
  })
  await page.goto(path)
  await expect(page.getByText('old.example.org')).toBeVisible()
  const name = page.getByLabel('Project name')
  await name.fill('Draft')
  await page.getByRole('button', { name: 'Verify installation' }).click()
  await expect(page.getByText(/Open your published site/)).toBeVisible()
  await expect(page.getByText('Pageview received')).toBeHidden()
  expect(reads).toEqual([null, null])
  await setHidden(page, true)
  await page.clock.fastForward(18000)
  const gate = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await gate.promise
    await route.fulfill({ json: { email: 'owner@example.org' } })
  })
  await setHidden(page, false)
  await page.clock.fastForward(5000)
  expect(reads).toEqual([null, null])
  view = { host: 'new.example.org', time: '2027-06-20T10:00:00.123451Z' }
  gate.resolve(undefined)
  await expect(page.getByText('new.example.org')).toBeVisible()
  expect(reads).toEqual([null, null, start])
  const retention = Promise.withResolvers<undefined>()
  let checks = 0
  await page.route(statusPath + '*', async (route) => {
    checks++
    await retention.promise
    await route.fallback()
  })
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('radio', { name: 'OpenRouter Lime' })).toBeVisible()
  await page.clock.fastForward(9000)
  expect(checks).toBe(0)
  view = undefined
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByText('Pageview received')).toBeVisible()
  await expect(page.getByText('new.example.org')).toHaveCount(0)
  retention.resolve(undefined)
  await expect.poll(() => reads.length).toBe(4)
  await expect(page.getByText('new.example.org')).toHaveCount(0)
  await expect(page.getByText('Pageview received')).toBeVisible()
  await page.getByRole('button', { name: 'Back to settings' }).click()
  await expect(name).toHaveValue('Draft')
  await expect(page.getByText('Start collecting pageviews')).toBeHidden()
  await expect(page.getByText('No pageviews remain in the retention period.')).toBeVisible()
  expect(reads).toEqual([null, null, start, start, null])
})

test('a missing tracking status checks project availability before leaving verification', async ({
  page,
}) => {
  await page.goto(path)
  await expect(page.getByText('Start collecting pageviews')).toBeVisible()
  const missing = { status: 404, json: { code: 'project_not_found' } }
  await page.route(statusPath, (route) => route.fulfill(missing))
  await page.route(endpoint, (route) => route.fulfill(missing))
  await page.getByRole('button', { name: 'Verify installation' }).click()
  await expect(page.getByText('Project not found')).toBeVisible()
})

test('a failed save while verifying returns to the draft and focuses the error', async ({
  page,
}) => {
  await page.route(endpoint, (route) =>
    route.fulfill(
      route.request().method() === 'PUT'
        ? { status: 429, json: { code: 'too_many_attempts' } }
        : { json: project },
    ),
  )
  await page.goto(path)
  const name = page.getByLabel('Project name')
  for (const draft of [' ', 'Pear']) {
    await name.fill(draft)
    await page.getByRole('button', { name: 'Verify installation' }).click()
    await page.getByRole('button', { name: 'All projects' }).click()
    await page.getByRole('dialog').getByText('Save changes').click()
    await expect(name).toBeVisible()
    await expect(name).toHaveValue(draft)
    await expect(draft.trim() ? page.getByRole('alert') : name).toBeFocused()
    await expect(page).toHaveURL(path)
  }
})

test('only the pressed action moves and reduced motion keeps it in place', async ({ page }) => {
  await page.goto(path)
  await page.getByLabel('Project name').fill('Pear')
  const save = page.getByRole('button', { name: 'Save changes' })
  const discard = page.getByRole('button', { name: 'Discard', exact: true })
  const choose = page.getByRole('button', { name: 'Choose picture' })
  for (const action of [save, choose]) {
    await action.hover()
    const top = () => action.evaluate((button) => button.getBoundingClientRect().top)
    const rest = await top()
    const neighbor = await discard.boundingBox()
    await page.mouse.down()
    await expect.poll(top).toBe(rest + 1)
    expect(await discard.boundingBox()).toEqual(neighbor)
    await page.mouse.move(0, 0)
    await page.mouse.up()
    await expect.poll(top).toBe(rest)
  }
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await save.hover()
  const rest = await save.boundingBox()
  await page.mouse.down()
  await expect(save).toHaveCSS('background-image', 'none')
  expect(await save.boundingBox()).toEqual(rest)
  await page.mouse.move(0, 0)
  await page.mouse.up()
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`the first edit keeps the name above the save bar and keyboard with ${reducedMotion} motion`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 650 })
    await page.emulateMedia({ reducedMotion })
    await page.goto(path)
    const name = page.getByLabel('Project name')
    await expect(name).toHaveValue('Orchard')
    await expect(page.getByText('Start collecting pageviews')).toBeVisible()
    await name.fill('Pear')
    await expect(page.getByRole('button', { name: 'Save changes' })).toBeVisible()
    await expect(name).toBeFocused()
    await expect
      .poll(() =>
        name.evaluate((el) => {
          const rect = el.getBoundingClientRect()
          return document.elementFromPoint(rect.x + rect.width / 2, rect.bottom - 1) === el
        }),
      )
      .toBe(true)
    await page.evaluate(() => {
      const viewport = window.visualViewport
      if (!viewport) throw new Error('Missing visual viewport')
      Object.defineProperty(viewport, 'height', { value: 260 })
      viewport.dispatchEvent(new Event('resize'))
    })
    await expect
      .poll(() => name.evaluate((el) => el.getBoundingClientRect().bottom))
      .toBeLessThanOrEqual(260)
    const save = page.getByRole('button', { name: 'Save changes' })
    await expect
      .poll(() => save.evaluate((el) => el.getBoundingClientRect().bottom))
      .toBeLessThanOrEqual(260)
    expect(await name.evaluate((el) => el.getBoundingClientRect().top)).toBeGreaterThanOrEqual(0)
    await page.evaluate(() => {
      window.scrollBy(0, 30)
    })
    const position = await page.evaluate(() => window.scrollY)
    await name.press('s')
    await expect(name).toHaveValue('Pears')
    expect(await page.evaluate(() => window.scrollY)).toBe(position)
  })
}
