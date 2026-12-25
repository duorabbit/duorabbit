import { mockTrackingHistory } from './tracking-history'
import { setHidden } from './visibility'
import { exerciseDomains } from './domain-controls'
import { expect, test, type Page, type Route } from '@playwright/test'

test.beforeEach(mockTrackingHistory)

test.use({ locale: 'uk-UA', timezoneId: 'Europe/Paris' })

const project = {
  id: 'z3v5x2mq7tbz',
  name: 'Saved',
  description: 'Server description',
  allowed_domains: ['example.org'],
  time_zone: 'UTC',
  has_picture: false,
}

async function openForm(
  page: Page,
  post: (route: Route) => Promise<void>,
  initial: (typeof project)[] = [],
) {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  let reads = 0
  await page.route('/api/projects', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ json: reads++ ? [project] : initial })
      : post(route),
  )
  await page.goto('/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(page.getByLabel('Project name')).toBeVisible()
}

async function captureCreation(page: Page) {
  const writes: unknown[] = []
  await openForm(page, async (route) => {
    writes.push(route.request().postDataJSON())
    await route.fulfill({ status: 201, json: project })
  })
  return writes
}

test('a guarded departure can cancel, discard, or create before continuing', async ({ page }) => {
  const writes = await captureCreation(page)
  const name = page.getByLabel('Project name')
  const dialog = page.getByRole('dialog')
  await name.fill('Discard')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await dialog.getByRole('button', { name: 'Cancel' }).press('Enter')
  await expect(name).toHaveValue('Discard')
  await page.getByRole('button', { name: 'All projects' }).click()
  await dialog.getByRole('button', { name: 'Discard' }).click()
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(name).toHaveValue('')
  await expect(page.getByLabel('Time zone', { exact: true })).toContainText('Europe/Paris')
  await name.fill('Shop')
  await expect(page.getByLabel('Allow all domains')).toBeChecked()
  await page.getByRole('button', { name: 'All projects' }).click()
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL('/projects')
  await expect(page.getByRole('listitem')).toContainText('Saved')
  expect(writes).toEqual([
    { name: 'Shop', description: '', allowed_domains: [], time_zone: 'Europe/Paris' },
  ])
})

test('limits count Unicode code points and distinct host names before submitting', async ({
  page,
}) => {
  const writes = await captureCreation(page)
  const submit = page.getByRole('button', { name: 'Create project' })
  const name = page.getByLabel('Project name')
  const domains = page.getByLabel('Add domains')
  const hosts = Array.from({ length: 20 }, (_, i) => 'shop' + String(i) + '.org')
  await name.fill('🐇'.repeat(101))
  await submit.click()
  await expect(name).toBeFocused()
  await name.fill('🐇'.repeat(100))
  await expect(page.getByLabel('Description')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /^(General|Tracking)$/ })).toHaveCount(0)
  await page.getByLabel('Restrict to specific domains').check()
  for (const value of ['*.site.org', 'site.org:80', 'site.org.', hosts.join(',') + ',extra.org']) {
    await domains.fill(value)
    await expect(submit).toBeDisabled()
    await expect(domains).toBeFocused()
    await expect(domains).toHaveAccessibleDescription(
      value.includes('extra') ? /20 distinct/ : /valid host/,
    )
  }
  await domains.fill(hosts.join(', ') + ', SHOP0.ORG')
  await submit.click()
  await expect(page.getByText('Project created')).toBeVisible()
  expect(writes).toEqual([
    {
      name: '🐇'.repeat(100),
      description: '',
      allowed_domains: hosts,
      time_zone: 'Europe/Paris',
    },
  ])
})

test('a rejected description focuses the form error and keeps the draft', async ({ page }) => {
  await openForm(page, (route) =>
    route.fulfill({ status: 400, json: { code: 'invalid_description' } }),
  )
  await page.getByLabel('Project name').fill('Draft')
  await page.getByLabel('Allow all domains').check()
  await page.getByRole('button', { name: 'Create project' }).press('Enter')
  await expect(page.getByRole('alert')).toHaveText('The server could not complete the request.')
  await expect(page.getByRole('alert')).toBeFocused()
  await expect(page.getByLabel('Project name')).toHaveValue('Draft')
})

test('each visible field validation error reveals and focuses its field without clearing the draft', async ({
  page,
}) => {
  let code = ''
  await openForm(page, (route) => route.fulfill({ status: 400, json: { code } }))
  await page.getByLabel('Project name').fill('Draft')
  await page.getByLabel('Restrict to specific domains').check()
  await page.getByLabel('Add domains').fill('site.org')
  for (const [failure, label, message] of [
    ['invalid_name', 'Project name', '100'],
    ['invalid_time_zone', 'Time zone', 'time zone'],
    ['invalid_domain', 'Add domains', 'host'],
    ['too_many_domains', 'Add domains', '20'],
  ] as const) {
    code = failure
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page.getByLabel(label, { exact: label === 'Time zone' })).toBeFocused()
    await expect(page.getByRole('alert')).toContainText(message)
    const submit = page.getByRole('button', { name: 'Create project' })
    await expect(submit).toBeEnabled()
    await expect(submit).toHaveAttribute('aria-busy', 'false')
    await expect(page.getByText('Project created')).toHaveCount(0)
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
  await page.getByLabel('Allow all domains').check()
  const submit = page.getByRole('button', { name: 'Create project' })
  await context.setOffline(true)
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('You’re offline.')
  await expect(page.getByRole('alert')).toBeFocused()
  await context.setOffline(false)
  await expect(submit).toBeEnabled()
  expect(writes).toBe(0)
  await submit.dblclick()
  const creating = page.getByRole('button', { name: 'Creating…', exact: true })
  await expect(creating).toBeDisabled()
  await expect(creating).toHaveAttribute('aria-busy', 'true')
  await expect(creating.locator('[aria-hidden="true"]')).toBeVisible()
  const cancel = page.getByRole('button', { name: 'Cancel' })
  await expect(cancel).toBeDisabled()
  await expect(creating).not.toHaveCSS(
    'opacity',
    await cancel.evaluate((el) => getComputedStyle(el).opacity),
  )
  await page.keyboard.press('Enter')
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
  await page.getByLabel('Allow all domains').check()
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
})

test.describe('small touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 }, colorScheme: 'dark' })
  test('the creation form fits and controls have room for touch', async ({ page }) => {
    await openForm(page, (route) => route.abort())
    await page.getByLabel('Project name').fill('x'.repeat(100))
    await expect(page.getByLabel('Description')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    for (const target of await page
      .locator('form :is(input:not([type=radio]),select,textarea,button)')
      .all()) {
      const box = await target.boundingBox()
      expect(box?.width).toBeGreaterThanOrEqual(44)
      expect(box?.height).toBeGreaterThanOrEqual(44)
    }
    await page.getByRole('button', { name: 'Cancel' }).tap()
    await page.getByRole('button', { name: 'Discard' }).tap()
    await expect(page.getByText('No projects yet')).toBeVisible()
  })
})

test('going offline between submit and the mutation leaves no write to resume', async ({
  page,
}) => {
  let writes = 0
  await openForm(page, async (route) => {
    writes++
    await route.abort()
  })
  await page.getByLabel('Project name').fill('Draft')
  await page.getByLabel('Allow all domains').check()
  await page.locator('form').evaluate((form: HTMLFormElement) => {
    form.requestSubmit()
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    window.dispatchEvent(new Event('offline'))
  })
  await expect(page.getByRole('alert')).toHaveText('You’re offline.')
  await page.evaluate(() => {
    Reflect.deleteProperty(navigator, 'onLine')
    window.dispatchEvent(new Event('online'))
  })
  await expect(page.getByLabel('Project name')).toHaveValue('Draft')
  await expect(page.getByRole('button', { name: 'Create project' })).toBeEnabled()
  expect(writes).toBe(0)
})

test('confirmation starts one refresh shared with the list', async ({ page }) => {
  await openForm(page, (route) => route.fulfill({ status: 201, json: project }))
  let reads = 0
  const release = Promise.withResolvers<undefined>()
  await page.route('/api/projects', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    reads++
    await release.promise
    await route.fulfill({ json: [{ ...project, name: 'Updated' }] })
  })
  await page.getByLabel('Project name').fill('Draft')
  await page.getByLabel('Allow all domains').check()
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByText('Project created')).toBeVisible()
  await expect.poll(() => reads).toBe(1)
  await expect(page).toHaveURL('/projects/' + project.id + '/settings')
  await expect(page.getByRole('group', { name: 'Project setup' })).toContainText(
    /Project.*Installation/,
  )
  await expect(page.getByRole('heading', { name: 'Install the tracking script' })).toBeFocused()
  await expect(page.locator('pre')).toContainText(project.id)
  await page.getByRole('button', { name: 'Skip for now' }).press('Enter')
  await expect(page.getByLabel('Project name')).toHaveValue('Saved')
  await expect(page.getByLabel('Description')).toHaveValue('Server description')
  await page.getByRole('button', { name: 'All projects' }).click()
  await expect(page.getByText('No projects yet')).toHaveCount(0)
  release.resolve(undefined)
  await expect(page.getByRole('listitem')).toContainText('Updated')
  expect(reads).toBe(1)
})

test('a failed check after a lost confirmation allows only a new read and ignores older reads', async ({
  page,
}) => {
  const requests: string[] = []
  const old = Promise.withResolvers<undefined>()
  const finished = Promise.withResolvers<undefined>()
  await openForm(
    page,
    async (route) => {
      requests.push('POST')
      if (requests.length === 1) await route.fulfill({ status: 201, json: project })
      else await route.fulfill({ status: 201, json: { name: 'Saved' } })
    },
    [project],
  )
  await page.route('/api/projects', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    requests.push('GET')
    if (requests.length === 2) {
      await old.promise
      await route.fulfill({ json: [] })
      finished.resolve(undefined)
    } else if (requests.length === 4) await route.fulfill({ status: 500, json: {} })
    else await route.fulfill({ json: [{ ...project, description: 'Fresh' }] })
  })
  const submit = page.getByRole('button', { name: 'Create project' })
  const view = page.getByRole('button', { name: 'View projects' })
  const add = page.getByRole('button', { name: 'New project' })
  await page.getByLabel('Project name').fill('First')
  await page.getByLabel('Allow all domains').check()
  await submit.click()
  await expect.poll(() => requests).toEqual(['POST', 'GET'])
  await page.getByRole('button', { name: 'All projects' }).click()
  await add.click()
  await page.getByLabel('Project name').fill('Saved')
  await page.getByLabel('Allow all domains').check()
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('Check')
  await view.click()
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()
  await expect(add).toHaveCount(0)
  await retry.click()
  await expect(page.getByText('Fresh')).toBeVisible()
  old.resolve(undefined)
  await finished.promise
  await expect(add).toBeVisible()
  await expect(page.getByText('Fresh')).toBeVisible()
  await expect(page.getByText('Project created')).toHaveCount(0)
  expect(requests).toEqual(['POST', 'GET', 'POST', 'GET', 'GET'])
})

for (const failure of ['timeout', 'server error'] as const) {
  test(`a ${failure} on create requires a fresh list even with a cached empty result`, async ({
    page,
  }) => {
    await page.clock.install()
    let writes = 0
    const release = Promise.withResolvers<undefined>()
    await openForm(page, async (route) => {
      writes++
      if (failure === 'timeout') await release.promise
      await route.fulfill({ status: 503, json: { code: 'internal_error' } })
    })
    await page.getByLabel('Project name').fill('Saved')
    await page.getByLabel('Allow all domains').check()
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect.poll(() => writes).toBe(1)
    await page.clock.fastForward(15000)
    await expect(page.getByRole('alert')).toContainText('Check')
    release.resolve(undefined)
    await page.getByRole('button', { name: 'View projects' }).click()
    await expect(page.getByRole('listitem')).toContainText('Saved')
    await expect(page.getByText('Project created')).toHaveCount(0)
    expect(writes).toBe(1)
  })
}

async function reduceMotionInAppearance(page: Page) {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
  await page.goto('/settings/appearance')
  await page.getByRole('radio', { name: 'On', exact: true }).press('Space')
}

for (const motion of ['normal', 'system', 'Appearance']) {
  test(`creation feedback respects ${motion} motion and survives a session check`, async ({
    page,
  }) => {
    await page.emulateMedia({
      colorScheme: motion === 'system' ? 'dark' : 'light',
      reducedMotion: motion === 'system' ? 'reduce' : 'no-preference',
    })
    if (motion === 'Appearance') await reduceMotionInAppearance(page)
    const release = Promise.withResolvers<undefined>()
    let posts = 0
    await openForm(page, async (route) => {
      posts++
      await release.promise
      await route.fulfill({ status: 201, json: project })
    })
    await page.getByLabel('Project name').fill('Saved')
    await page.getByRole('button', { name: 'Create project' }).click()
    const spinner = page.getByRole('button', { name: 'Creating…' }).locator('[aria-hidden="true"]')
    await expect(spinner).toBeVisible()
    expect(await spinner.evaluate((icon) => icon.getAnimations().length)).toBe(
      motion === 'normal' ? 1 : 0,
    )
    const status = page.getByRole('status').filter({ hasText: 'Project created' })
    await expect(status).toHaveCount(0)
    let starts = 0
    await page.exposeFunction('recordCheck', () => starts++)
    await page.evaluate(() => {
      document.addEventListener('animationstart', (event) => {
        const icons = document.querySelectorAll('[role="status"] [aria-hidden="true"]')
        if (Array.from(icons).some((icon) => event.composedPath().includes(icon)))
          (window as Window & typeof globalThis & { recordCheck(): void }).recordCheck()
      })
    })
    release.resolve(undefined)
    await expect(page).toHaveURL('/projects/' + project.id + '/settings')
    await expect(status).toHaveText('Project created')
    const check = status.locator('[aria-hidden="true"]')
    await expect(check).toBeVisible()
    const expected = motion === 'normal' ? 1 : 0
    await expect.poll(() => starts).toBe(expected)
    // Removing the transition class can reject an animation's finished promise.
    const animations = () => check.evaluate((icon) => icon.getAnimations().length)
    await expect.poll(animations).toBe(0)
    for (const hidden of [true, false]) {
      await setHidden(page, hidden)
      await expect(status).toBeVisible({ visible: !hidden })
    }
    await expect(check).toBeVisible()
    expect(await animations()).toBe(0)
    expect(starts).toBe(expected)
    expect(posts).toBe(1)
  })
}

test('simultaneous submissions only create one project', async ({ page }) => {
  let posts = 0
  await openForm(page, async (route) => {
    posts++
    await route.fulfill({ status: 201, json: project })
  })
  await page.getByLabel('Project name').fill('Saved')
  await page.getByLabel('Restrict to specific domains').check()
  await page.getByLabel('Add domains').fill('example.org')
  await page.locator('form').evaluate((form: HTMLFormElement) => {
    form.requestSubmit()
    form.requestSubmit()
  })
  await expect(page).toHaveURL('/projects/' + project.id + '/settings')
  expect(posts).toBe(1)
})

test('confirmed creation refreshes another tab without navigating it or repeating the write', async ({
  page,
  context,
}) => {
  let writes = 0
  const other = await context.newPage()
  await other.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await other.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await other.route('/api/projects', (route) => {
    if (route.request().method() !== 'GET') throw new Error('Unexpected write from the list')
    return route.fulfill({ json: writes ? [project] : [] })
  })
  await other.goto('/projects?view=all')
  await expect(other.getByText('No projects yet')).toBeVisible()
  await openForm(page, async (route) => {
    writes++
    await route.fulfill({ status: 201, json: project })
  })
  await page.getByLabel('Project name').fill('Saved')
  await page.getByLabel('Restrict to specific domains').check()
  await page.getByLabel('Add domains').fill('example.org')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL('/projects/' + project.id + '/settings')
  await expect(other.getByRole('listitem')).toContainText('Saved')
  await expect(other).toHaveURL('/projects?view=all')
  expect(writes).toBe(1)
})

test('only a valid restriction can be submitted or saved before leaving', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const writes = await captureCreation(page)
  const submit = page.getByRole('button', { name: 'Create project' })
  const input = page.getByLabel('Add domains')
  const name = page.getByLabel('Project name')
  await name.fill('Shop')
  await page.getByLabel('Allow all domains').press('ArrowDown')
  await expect(input).toHaveAccessibleDescription(/at least one host.*subdomains/)
  await expect(submit).toBeDisabled()
  await input.fill('   ')
  await expect(submit).toBeDisabled()
  await name.press('Control+s')
  await expect(input).toBeFocused()
  await input.fill('example.org')
  await expect(submit).toBeEnabled()
  await input.press('Enter')
  await input.fill('*.invalid.org')
  await expect(submit).toBeDisabled()
  await name.press('Enter')
  await page.getByRole('button', { name: 'Cancel' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('button', { name: 'Create project' })).toBeDisabled()
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await input.clear()
  const remove = page.getByRole('button', { name: 'Remove example.org' })
  await remove.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Remove example.org')
  await remove.click()
  await expect(submit).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  expect(writes).toEqual([])
  await input.fill('https://SHOP.org/path')
  await expect(submit).toBeEnabled()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await dialog.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL('/projects')
  expect(writes).toEqual([
    { name: 'Shop', description: '', allowed_domains: ['shop.org'], time_zone: 'Europe/Paris' },
  ])
})

test('allowing all ignores hidden tags and invalid input', async ({ page }) => {
  const writes = await captureCreation(page)
  await page.getByLabel('Project name').fill('Shop')
  await page.getByLabel('Restrict to specific domains').check()
  const input = page.getByLabel('Add domains')
  await input.fill('example.org')
  await input.press(',')
  await input.fill('*.example.org')
  await page.getByLabel('Allow all domains').check()
  await expect(page.getByRole('textbox', { name: 'Add domains' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL('/projects/' + project.id + '/settings')
  expect(writes).toEqual([
    { name: 'Shop', description: '', allowed_domains: [], time_zone: 'Europe/Paris' },
  ])
})

test('the time zone dialog blocks the save shortcut behind it', async ({ page }) => {
  const writes = await captureCreation(page)
  await page.getByLabel('Project name').fill('Shop')
  await page.getByLabel('Time zone', { exact: true }).click()
  const search = page.getByRole('combobox', { name: 'Find a time zone' })
  await search.press('Control+s')
  await search.press('Meta+s')
  await search.press('Tab')
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeFocused()
  await expect(page.getByRole('tooltip')).toHaveText('Close')
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Time zone', { exact: true })).toBeFocused()
  expect(writes).toEqual([])
})

test('New project explains that settings can change without prefilling the draft', async ({
  page,
}) => {
  const writes = await captureCreation(page)
  await expect(page.getByText('You can change these settings later.')).toBeVisible()
  const name = page.getByRole('textbox', { name: 'Project name' })
  await expect(name).toHaveAttribute('placeholder', 'e.g. Orbit Design')
  await expect(name).toHaveValue('')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page).toHaveURL('/projects')
  expect(writes).toEqual([])
})

for (const width of [320, 767, 768, 1440]) {
  test(`New project fits the workspace at ${String(width)}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    await page.emulateMedia({
      colorScheme: width < 768 ? 'dark' : 'light',
      reducedMotion: 'reduce',
    })
    await openForm(page, (route) => route.abort())
    const header = await page.locator('header').boundingBox()
    const field = await page.getByLabel('Project name').boundingBox()
    const cancel = await page.getByRole('button', { name: 'Cancel' }).boundingBox()
    const create = await page.getByRole('button', { name: 'Create project' }).boundingBox()
    if (!header || !field || !cancel || !create) throw new Error('Missing project controls')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    expect(field.x + field.width / 2).toBeCloseTo(header.x + header.width / 2, 0)
    expect(create.x + create.width).toBeCloseTo(field.x + field.width, 0)
    if (width < 768) {
      expect(field.x).toBeGreaterThan(0)
      expect(field.width).toBeGreaterThanOrEqual(width - 48)
      expect(create.width).toBe(field.width)
      expect(cancel.width).toBe(field.width)
      expect(create.y + create.height).toBeLessThanOrEqual(cancel.y)
    } else {
      expect(field.width).toBe(Math.min(500, header.width - 44))
      expect(cancel.x + cancel.width).toBeLessThan(create.x)
      expect(cancel.y).toBeCloseTo(create.y, 0)
    }
  })
}

test('domain controls in New project', async ({ page }) => {
  await captureCreation(page)
  await exerciseDomains(page)
})

test('installation switches steps by keyboard and survives a visit to Appearance', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const writes = await captureCreation(page)
  await page.getByLabel('Project name').fill('Shop')
  await page.getByRole('button', { name: 'Create project' }).press('Enter')
  const publish = page.getByRole('button', { name: 'I’ve published the script' })
  await expect(publish).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await publish.press('Enter')
  await expect(page.getByRole('heading', { name: /Visit your site/ })).toBeFocused()
  await expect(page.locator('pre')).toHaveCount(0)
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('radio', { name: 'OpenRouter Lime' }).click()
  await page.getByRole('button', { name: 'Close', exact: true }).press('Enter')
  await expect(page.getByRole('button', { name: 'Profile' })).toBeFocused()
  await page.getByRole('button', { name: 'Show script' }).press('Enter')
  await expect(page.getByRole('heading', { name: /Add the script/ })).toBeFocused()
  await expect(page.locator('pre')).toContainText(project.id)
  expect(writes).toHaveLength(1)
})

test('installation waits for a fresh boundary and keeps it across steps and later pageviews', async ({
  page,
}) => {
  await page.clock.install()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const start = '2027-06-20T10:00:00.123450Z'
  const gate = Promise.withResolvers<undefined>()
  const reads: (string | null)[] = []
  let view: { time: string; host: string } | undefined = { time: start, host: 'old.example.org' }
  await page.route('**/tracking-status*', async (route) => {
    reads.push(new URL(route.request().url()).searchParams.get('since'))
    await gate.promise
    await route.fulfill({ json: { server_time: start, has_pageviews: true, last_pageview: view } })
  })
  await captureCreation(page)
  await page.getByLabel('Project name').fill('Shop')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByText('Preparing verification…')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Copy script' })).toBeVisible()
  await page.getByRole('button', { name: /published the script/ }).click()
  const instructions = page.getByText(/Open your published site/)
  await expect(instructions).toBeHidden()
  await page.clock.fastForward(9000)
  expect(reads).toEqual([null])
  gate.resolve(undefined)
  await expect(instructions).toBeVisible()
  await page.getByRole('button', { name: 'Show script' }).click()
  const success = page.getByText('Pageview received', { exact: true })
  await expect(success).toBeHidden()
  view = { time: '2027-06-20T10:00:00.123451Z', host: 'one.example.org' }
  await page.clock.fastForward(3000)
  await expect(success).toBeVisible()
  await expect(success).toBeFocused()
  await expect(page.getByText(view.host, { exact: true })).toBeVisible()
  view = { time: '2027-06-20T10:00:00.123452Z', host: 'two.example.org' }
  await page.clock.fastForward(3000)
  await expect(page.getByText(view.host, { exact: true })).toBeVisible()
  await expect(page.locator('time')).toContainText(/10:00:00.*UTC/)
  expect(reads).toEqual([null, start, start])
  await page.getByRole('button', { name: 'Continue to project' }).click()
  await expect(page.getByText('two.example.org', { exact: true })).toBeVisible()
  await page.clock.fastForward(9000)
  expect(reads).toEqual([null, start, start, null])
})

async function receiveOnScriptStep(page: Page) {
  const now = new Date('2027-06-20T10:00:00Z')
  await page.clock.install({ time: now })
  await page.route('**/tracking-status*', (route) =>
    route.fulfill({
      json: {
        server_time: '2027-06-20T10:00:00.000000Z',
        has_pageviews: true,
        last_pageview: { time: '2027-06-20T10:00:01.000000Z', host: 'first.example.org' },
      },
    }),
  )
  await captureCreation(page)
  await page.getByLabel('Project name').fill('Shop')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByText('Waiting for a new pageview…')).toBeVisible()
  await page.getByRole('button', { name: 'Copy script' }).focus()
  await page.clock.pauseAt(new Date(now.getTime() + 60000))
  await expect(page.getByText('Waiting for a new pageview…')).toBeHidden()
}

test('a first pageview stays beside the script for a second before expanding', async ({ page }) => {
  await receiveOnScriptStep(page)
  const next = page.getByRole('button', { name: 'Continue to project' })
  await page.clock.runFor(900)
  await expect(page.locator('pre')).toBeVisible()
  await expect(next).toBeHidden()
  await expect(page.getByText('Pageview received')).toBeHidden()
  await page.clock.runFor(250)
  await expect(page.locator('pre')).toBeHidden()
  await expect(next).toBeHidden()
  await expect(page.getByText('Pageview received')).toBeHidden()
  await page.clock.runFor(500)
  await expect(next).toBeVisible()
  await expect(page.getByText('first.example.org')).toBeVisible()
  await expect(page.getByText('Pageview received')).toBeFocused()
})

test('leaving during the first beat cancels the confirmation', async ({ page }) => {
  await receiveOnScriptStep(page)
  await page.clock.runFor(400)
  await page.getByRole('button', { name: 'Skip for now' }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Project settings' })).toBeVisible()
  await page.clock.runFor(2000)
  await expect(page.getByText('Pageview received')).toBeHidden()
  await expect(page.getByRole('button', { name: 'Continue to project' })).toBeHidden()
})

test('a hidden installation resumes the beat without restarting the expansion', async ({
  page,
}) => {
  await receiveOnScriptStep(page)
  await page.clock.runFor(600)
  await setHidden(page, true)
  await page.clock.fastForward(9000)
  await page.route('**/tracking-status?*', (route) =>
    route.fulfill({
      json: {
        server_time: '2027-06-20T10:00:03.000000Z',
        last_pageview: { time: '2027-06-20T10:00:02.000000Z', host: 'second.example.org' },
      },
    }),
  )
  const resumed = page.waitForResponse('**/tracking-status?*')
  await setHidden(page, false)
  await resumed
  await page.clock.runFor(300)
  await expect(page.locator('pre')).toBeVisible()
  await page.getByRole('button', { name: 'Skip for now' }).focus()
  await page.clock.runFor(800)
  await expect(page.getByText('second.example.org')).toBeVisible()
  await expect(page.getByText('Pageview received')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Continue to project' })).toBeVisible()
})

test('reduced motion in Appearance skips the first beat immediately', async ({ page }) => {
  await reduceMotionInAppearance(page)
  await receiveOnScriptStep(page)
  await expect(page.getByRole('button', { name: 'Continue to project' })).toBeVisible()
})

test('a draft confirmation blocks the sidebar shortcut', async ({ page }) => {
  await captureCreation(page)
  await page.getByLabel('Project name').fill('Draft')
  await page.getByRole('button', { name: 'All projects' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Cancel' }).press('Control+Backslash')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible()
})

test('domain feedback keeps the hint and focus visible while correcting a draft', async ({
  page,
}) => {
  const writes = await captureCreation(page)
  const name = page.getByLabel('Project name')
  await name.fill('Shop')
  await page.getByLabel('Restrict to specific domains').check()
  const domains = page.getByLabel('Add domains')
  await domains.fill('*.site.org')
  await expect(domains).toHaveAccessibleDescription(/includes its subdomains.*valid host/)
  await expect(domains).toBeFocused()
  await expect(domains).toHaveCSS('box-shadow', /0px 0px 0px 3px/)
  await expect(domains).toHaveCSS('border-color', 'rgb(189, 52, 45)')
  await domains.fill('site.org')
  await expect(domains).toHaveAccessibleDescription(/includes its subdomains\.$/)
  await expect(domains).toHaveCSS('box-shadow', /0px 0px 0px 3px/)
  await expect(domains).toHaveCSS('border-color', 'rgb(32, 32, 32)')
  await expect(name).toHaveValue('Shop')
  expect(writes).toEqual([])
})

test('a phone user can reach View projects above the keyboard before the list is checked', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await openForm(page, (route) => route.abort())
  let reads = 0
  await page.route('/api/projects', (route) => {
    if (route.request().method() !== 'GET') return route.fallback()
    reads++
    return route.fulfill({ json: [project] })
  })
  const name = page.getByLabel('Project name')
  await name.fill('Saved')
  await page.evaluate(() => {
    const viewport = window.visualViewport
    if (!viewport) throw new Error('Missing visual viewport')
    Object.defineProperty(viewport, 'height', { value: 260 })
    viewport.dispatchEvent(new Event('resize'))
  })
  await name.press('Enter')
  const alert = page.getByRole('alert')
  await expect(alert).toBeFocused()
  await expect
    .poll(() => alert.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(260)
  await page.keyboard.press('Tab')
  const view = page.getByRole('button', { name: 'View projects' })
  await expect(view).toBeFocused()
  await expect
    .poll(() => view.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(260)
  expect(reads).toBe(0)
  await view.press('Enter')
  await expect(page.getByRole('listitem')).toContainText('Saved')
  expect(reads).toBe(1)
})
