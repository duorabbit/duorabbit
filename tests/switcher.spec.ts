import { mockTrackingHistory } from './tracking-history'
import { expect, test } from '@playwright/test'

test.beforeEach(mockTrackingHistory)

const site = (i: number) => ({
  id: 'a' + String(i).padStart(11, '0'),
  name: i < 2 ? 'Shop' : 'Site ' + String(i),
  description: '',
  allowed_domains: i < 2 ? [] : ['shop' + String(i) + '.org', 'news' + String(i) + '.org'],
  time_zone: 'UTC',
  has_picture: false,
})
const sites = Array.from({ length: 50 }, (_, i) => site(i))
test.beforeEach(async ({ context }) => {
  await context.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await context.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await context.route('/api/projects', (route) => route.fulfill({ json: sites }))
  await context.route('/api/projects/*', (route) =>
    route.fulfill({ json: sites.find((site) => route.request().url().endsWith(site.id)) }),
  )
})
test('switch by a secondary domain among fifty sites and distinguish sites without domains', async ({
  page,
}) => {
  await page.goto('/projects')
  const trigger = page.getByRole('button', { name: /Switch project/ })
  await trigger.click({ timeout: 3000 })
  const menu = page.getByRole('dialog', { name: 'Switch project' })
  const search = menu.getByRole('searchbox')
  await expect(search).toBeFocused()
  await search.fill('shop')
  await expect(menu.getByText(site(0).id)).toBeVisible()
  await expect(menu.getByText(site(1).id)).toBeVisible()
  await search.fill('NEWS49')
  await search.press('Enter')
  await expect(page).toHaveURL('/projects/' + site(49).id + '/settings')
  await expect(trigger).toHaveAccessibleName(/Site 49/)
  await trigger.click()
  await expect(menu.locator('[aria-current=true]')).toContainText('Site 49')
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})
test('the palette keeps the five most recent active visits and follows keyboard selection', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const i of [19, 20, 4, 5, 6, 7]) {
    await page.goto('/projects/' + site(i).id + '/settings')
    await expect(page.getByRole('heading', { name: 'Site ' + String(i) })).toBeVisible()
  }
  await page.keyboard.press('Control+k')
  const menu = page.getByRole('dialog')
  await expect(
    menu.getByRole('group', { name: 'Recent projects' }).getByRole('button', { name: /^Site/ }),
  ).toHaveCount(5, { timeout: 1500 })
  await expect(
    menu
      .getByRole('group', { name: 'Recent projects' })
      .getByRole('button', { name: /^Site 19\b/ }),
  ).toHaveCount(0)
  for (const [index, id] of [7, 6, 5, 4, 20].entries()) {
    await expect(
      menu
        .getByRole('group', { name: 'Recent projects' })
        .getByRole('button', { name: /^Site/ })
        .nth(index),
    ).toHaveAccessibleName(new RegExp('\\bSite ' + String(id) + '\\b'))
  }
  const visits = await page.evaluate(() => localStorage.getItem('recentProjects'))
  expect(JSON.parse(visits ?? 'null')).toEqual([7, 6, 5, 4, 20].map((id) => site(id).id))
  const others = menu.getByRole('button', { name: /^Site (2|19)\b/ })
  await expect(others.first()).toHaveAccessibleName(/^Site 2\b/)
  const search = menu.getByRole('searchbox')
  await search.fill('Site')
  await expect(menu.getByRole('button', { name: /^Site / }).first()).toHaveAccessibleName(
    /^Site 7 /,
  )
  await expect(others.first()).toHaveAccessibleName(/^Site 2\b/)
  await search.fill('')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/projects/' + site(6).id + '/settings')
  await page.keyboard.press('Meta+k')
  await menu.getByRole('button', { name: 'All projects' }).click()
  await expect(page).toHaveURL('/projects')
  await page.keyboard.press('Control+k')
  await expect(menu.locator('[aria-current=true]')).toContainText('Site 6')
  await menu.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL('/projects/new')
  await expect(page.getByLabel('Project name')).toBeVisible()
})
test('with only trash the sidebar offers creation and no project shortcut', async ({ page }) => {
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: [{ ...sites[0], delete_at: '2028-12-27T09:30:00Z' }] }),
  )
  await page.goto('/projects')
  await expect(page.getByText('No active projects')).toBeVisible()
  await expect(page.getByRole('button', { name: /Profile/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /Switch project/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'Restore a project from Trash' }).click()
  await expect(page.getByRole('button', { name: 'Restore', exact: true })).toBeEnabled()
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('link', { name: 'New project' })
    .click({ timeout: 2000 })
  await expect(page).toHaveURL('/projects/new')
  await expect(page.getByLabel('Project name')).toBeVisible()
})
test('access masking closes private search and Appearance leaves the shortcut inactive', async ({
  page,
}) => {
  await page.goto('/projects')
  const trigger = page.getByRole('button', { name: 'Switch project' })
  await trigger.click()
  const menu = page.getByRole('dialog', { name: 'Switch project' })
  await expect(menu).toBeVisible()
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
  })
  await expect(menu).toHaveCount(0)
  await expect(page.locator('body')).toBeFocused()
  await page.keyboard.press('Control+k')
  await expect(menu).toHaveCount(0)
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL('/settings/appearance')
  await page.keyboard.press('Control+k')
  await expect(menu).toHaveCount(0)
})

test('removed projects leave history even after restoration and creation works from settings', async ({
  page,
}) => {
  const path = '/projects/' + site(4).id + '/settings'
  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'Site 4' })).toBeVisible()
  await page.route(
    '/api/projects',
    (route) =>
      route.fulfill({ json: [site(5), { ...site(4), delete_at: '2028-12-27T09:30:00Z' }] }),
    { times: 1 },
  )
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Switch project' }).click()
  const menu = page.getByRole('dialog')
  await menu.getByRole('searchbox').fill('Site 4')
  await expect(menu.getByText('No matching projects')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Switch project' }).click()
  await expect(menu.getByText('Recent projects')).toHaveCount(0)
  await menu.getByRole('searchbox').fill('Site 4')
  await menu
    .getByRole('button', { name: /^Site 4 / })
    .first()
    .click()
  await expect(page).toHaveURL(path)
  await page.getByRole('button', { name: /Switch project/ }).click()
  await menu.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL('/projects/new')
  await expect(page.getByLabel('Project name')).toBeVisible()
})
test('phone header opens project search and restores focus after rotation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/projects/' + site(2).id + '/settings')
  const picker = page.getByRole('button', { name: 'Switch project Site 2' })
  await expect(picker).toBeVisible({ timeout: 2000 })
  await picker.click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('searchbox')).toBeFocused()
  await page.setViewportSize({ width: 568, height: 320 })
  await expect.poll(async () => sheet.evaluate((el) => el.getBoundingClientRect().bottom)).toBe(320)
  await page.keyboard.press('Escape')
  await expect(picker).toBeFocused()
})
test.describe('phone navigation', () => {
  test.use({ hasTouch: true })
  for (const width of [320, 390, 728, 767]) {
    test('four reports and project settings at ' + String(width), async ({ page }) => {
      await page.emulateMedia({ colorScheme: width === 320 ? 'dark' : 'light' })
      await page.setViewportSize({ width, height: 568 })
      const path = '/projects/' + site(2).id + '/settings'
      await page.goto(path)
      const tabs = page.getByRole('navigation', { name: 'Navigation' })
      await expect(tabs.getByRole('button')).toHaveCount(4, { timeout: 2000 })
      for (const name of ['Overview', 'Sources', 'Pages', 'Audience']) {
        await expect(tabs.getByRole('button', { name })).toBeDisabled()
      }
      for (const button of await page.locator('header, nav').getByRole('button').all()) {
        const box = await button.boundingBox()
        expect(box?.width).toBeGreaterThanOrEqual(44)
        expect(box?.height).toBeGreaterThanOrEqual(44)
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
      const last = page.getByRole('button', { name: 'Delete project' })
      await expect(last).toBeVisible()
      await page.evaluate(() => {
        window.scrollTo(0, document.documentElement.scrollHeight)
      })
      const top = await tabs.evaluate((el) => el.getBoundingClientRect().top)
      await expect
        .poll(() => last.evaluate((el) => el.getBoundingClientRect().bottom))
        .toBeLessThanOrEqual(top)
      // Playwright skips disabled controls unless forced. A tap still explains the report.
      await tabs.getByRole('button', { name: 'Pages' }).tap({ force: true })
      await expect(page.getByRole('tooltip')).toContainText('Pages · Coming soon')
      const picker = page.getByRole('button', { name: 'Switch project Site 2' })
      await picker.tap()
      const menu = page.getByRole('dialog', { name: 'Switch project' })
      const settings = menu.getByRole('link', { name: 'Project settings' })
      await expect(settings).toHaveAttribute('aria-current', 'page')
      await menu.getByRole('button', { name: 'All projects' }).tap()
      await expect(page).toHaveURL('/projects')
      await picker.tap()
      await settings.tap()
      await expect(page).toHaveURL(path)
      await expect(menu).toBeHidden()
    })
  }
})

test('resizing closes navigation and preserves the project draft and sidebar preference', async ({
  page,
}) => {
  await page.setViewportSize({ width: 767, height: 540 })
  await page.goto('/projects/' + site(2).id + '/settings')
  const name = page.getByLabel('Project name')
  await name.fill('Draft')
  const picker = page.getByRole('button', { name: 'Switch project Site 2' })
  await picker.click()
  await expect(page.getByRole('searchbox')).toBeFocused()
  await page.setViewportSize({ width: 768, height: 540 })
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(picker).toBeFocused()
  const expand = page.getByRole('button', { name: 'Expand sidebar' })
  await expand.click()
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible()
  await page.setViewportSize({ width: 1200, height: 600 })
  const collapse = page.getByRole('button', { name: 'Collapse sidebar' })
  await expect(collapse).toBeFocused()
  await collapse.click()
  await page.setViewportSize({ width: 1199, height: 600 })
  await expect(expand).toBeVisible()
  await page.setViewportSize({ width: 767, height: 540 })
  await expect(page.getByRole('complementary')).toBeHidden()
  await expect(expand).toBeFocused()
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Profile' })).toBeVisible()
  await page.setViewportSize({ width: 1200, height: 600 })
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(profile).toBeFocused()
  await expect(expand).toBeVisible()
  await expect(name).toHaveValue('Draft')
})

test('phone search stays above the on-screen keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Switch project' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('searchbox')).toBeFocused()
  await sheet.getByRole('searchbox').fill('Site')
  await page.evaluate(() => {
    const viewport = window.visualViewport
    if (!viewport) throw new Error('Missing visual viewport')
    Object.defineProperty(viewport, 'height', { value: 260 })
    viewport.dispatchEvent(new Event('resize'))
  })
  await expect
    .poll(() => sheet.evaluate((el) => el.getBoundingClientRect().bottom), { timeout: 1500 })
    .toBe(260)
  await expect(sheet.getByRole('searchbox')).toBeInViewport()
  const close = sheet.getByRole('button', { name: 'Close' })
  const searchTop = await sheet
    .getByRole('searchbox')
    .evaluate((el) => el.getBoundingClientRect().top)
  await expect
    .poll(() => close.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(searchTop)
  await close.click()
  await expect(page.getByRole('button', { name: 'Switch project' })).toBeFocused()
})

test('phone drawer and profile keep their controls reachable and restore focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.route('/api/me', (route) =>
    route.fulfill({ json: { email: 'a'.repeat(60) + '@example.org' } }),
  )
  await page.goto('/projects')
  const menu = page.getByRole('button', { name: 'Expand sidebar' })
  await menu.press('Enter')
  const drawer = page.getByRole('dialog', { name: 'Navigation' })
  await expect(drawer).toBeVisible()
  await page.setViewportSize({ width: 568, height: 320 })
  await expect(drawer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(menu).toBeFocused()
  await page.setViewportSize({ width: 320, height: 568 })
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.press('Enter')
  const sheet = page.getByRole('dialog', { name: 'Profile' })
  await expect(sheet).toHaveCSS('bottom', '0px')
  expect(await sheet.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await page.keyboard.press('Escape')
  await expect(profile).toBeFocused()
})

test('touch users can dismiss full-height search before access masking', async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 })
  await page.goto('/projects')
  const picker = page.getByRole('button', { name: 'Switch project' })
  await picker.click()
  const sheet = page.getByRole('dialog')
  const close = sheet.getByRole('button', { name: 'Close' })
  await expect(close).toBeVisible({ timeout: 1500 })
  await close.click()
  await expect(picker).toBeFocused()
  await picker.click()
  await expect(sheet).toBeVisible()
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  )
  await expect(sheet).toHaveCount(0)
  await expect(picker).toBeHidden()
})

test('leaving a direct Appearance visit opens the only project', async ({ page }) => {
  await page.route('/api/projects', (route) => route.fulfill({ json: [site(2)] }))
  await page.goto('/settings/appearance')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/projects/' + site(2).id + '/settings')
})

test('the breadcrumb and sidebar connect the list and selected project', async ({ page }) => {
  const path = '/projects/' + site(2).id + '/settings'
  await page.goto(path)
  const sidebar = page.getByRole('complementary')
  const settings = sidebar.getByRole('link', { name: 'Project settings' })
  await expect(settings).toHaveAttribute('aria-current', 'page')
  await page
    .getByRole('navigation', { name: 'Breadcrumb' })
    .getByRole('link', { name: 'All projects' })
    .click()
  await expect(page).toHaveURL('/projects')
  await page.setViewportSize({ width: 900, height: 800 })
  await settings.click()
  await expect(page).toHaveURL(path)
})

test('collapsed navigation explains icons on focus and hover', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 })
  await page.goto('/projects')
  for (const label of [
    'Expand sidebar',
    'Switch project',
    'All projects',
    'Trash',
    'Profile',
    'New project',
  ]) {
    const trigger = page.getByRole(label === 'New project' ? 'link' : 'button', { name: label })
    await trigger.focus()
    await expect(page.getByRole('tooltip')).toContainText(label)
    await trigger.blur()
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await trigger.hover()
    await expect(page.getByRole('tooltip')).toContainText(label)
    await page.mouse.move(500, 400)
  }
})

test('leaving Appearance after a reload returns to the remembered project', async ({ page }) => {
  const path = '/projects/' + site(3).id + '/settings'
  await page.goto(path)
  await expect(page.getByRole('heading', { name: 'Site 3' })).toBeVisible()
  await page.goto('/settings/appearance')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page).toHaveURL(path)
})
const settingsPath = (i: number) => '/projects/' + site(i).id + '/settings'

test('a slow opening cannot replace a later choice in another tab', async ({ page, context }) => {
  const release = Promise.withResolvers<undefined>()
  const endpoint = '/api/projects/' + site(2).id
  await page.route(endpoint, async (route) => {
    await release.promise
    await route.fulfill({ json: site(2) })
  })
  const pending = page.waitForRequest(endpoint)
  await page.goto(settingsPath(2))
  await pending
  const other = await context.newPage()
  await other.goto(settingsPath(3))
  await expect(other.getByLabel('Project name')).toHaveValue('Site 3')
  await other.close()
  release.resolve(undefined)
  await expect(page.getByLabel('Project name')).toHaveValue('Site 2')
  await page.goto('/')
  await expect(page).toHaveURL(settingsPath(3))
})

for (const blocked of [false, true]) {
  test(`password change forgets private choices with ${blocked ? 'read-only' : 'writable'} storage`, async ({
    page,
    context,
  }) => {
    await page.goto(settingsPath(2))
    await expect(page.getByLabel('Project name')).toHaveValue('Site 2')
    const other = await context.newPage()
    await other.goto('/projects')
    await other.getByRole('button', { name: 'Switch project' }).click()
    await other.getByRole('button', { name: 'Custom order' }).click()
    await other.getByRole('button', { name: /^Pin Site 4 / }).click()
    const stale = await other.evaluate(() => localStorage.getItem('projectOrder'))
    await other.getByRole('dialog').getByRole('searchbox').fill('private')
    if (blocked) {
      for (const tab of [page, other])
        await tab.evaluate(() => {
          Storage.prototype.setItem = Storage.prototype.removeItem = () => {
            throw new Error('Blocked')
          }
        })
    }
    await page.route('/api/password', (route) => route.fulfill({ status: 204 }))
    await page.getByRole('button', { name: 'Profile' }).click()
    await page.getByRole('link', { name: 'Account' }).click()
    await page.getByLabel('Current password', { exact: true }).fill('old secret')
    await page.getByLabel('New password', { exact: true }).fill('new secret')
    await page.getByLabel('Repeat new password').fill('new secret')
    await page.getByRole('button', { name: 'Change password' }).click()
    await expect(page.getByText('Password changed.')).toBeVisible()
    await expect(other.getByRole('dialog')).toHaveCount(0)
    await other.getByRole('button', { name: 'Switch project' }).click()
    const menu = other.getByRole('dialog')
    await other.evaluate((value) => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'projectOrder', newValue: value }))
    }, stale)
    await expect(menu.getByRole('button', { name: 'Recent', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
      { timeout: 1500 },
    )
    await expect(menu.getByRole('button', { name: /^Unpin / })).toHaveCount(0)
    await expect(menu.getByRole('searchbox')).toHaveValue('')
    await expect(menu.getByText('Recent projects')).toHaveCount(0)
    await menu.getByRole('searchbox').fill('Site 3')
    await menu.getByRole('searchbox').press('Enter')
    await expect(other.getByLabel('Project name')).toHaveValue('Site 3')
    await other.evaluate(() => {
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'recentProjects', newValue: '["a00000000002"]' }),
      )
    })
    await other.keyboard.press('Control+k')
    await expect(
      menu
        .getByRole('group', { name: 'Recent projects' })
        .getByRole('button', { name: /^Site 3\b/ }),
    ).toBeVisible()
    await expect(
      menu
        .getByRole('group', { name: 'Recent projects' })
        .getByRole('button', { name: /^Site 2\b/ }),
    ).toHaveCount(0)
  })
}

for (const path of ['/', '/projects']) {
  test(`a late list on ${path} keeps the newer choice from another tab`, async ({
    page,
    context,
  }) => {
    const release = Promise.withResolvers<undefined>()
    await page.route(
      '/api/projects',
      async (route) => {
        await release.promise
        await route.fulfill({ json: [site(2)] })
      },
      { times: 1 },
    )
    const pending = page.waitForRequest('/api/projects')
    await page.goto(path)
    await pending
    const other = await context.newPage()
    await other.goto(settingsPath(3))
    await expect(other.getByLabel('Project name')).toHaveValue('Site 3')
    release.resolve(undefined)
    if (path === '/') await expect(page.getByLabel('Project name')).toHaveValue('Site 2')
    else await expect(page.getByRole('listitem')).toHaveCount(1)
    await page.goto('/')
    await expect(page).toHaveURL(settingsPath(3))
  })
}

test('only home chooses the single project on a direct visit', async ({ page }) => {
  await page.route('/api/projects', (route) => route.fulfill({ json: [site(2)] }))
  const details: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/api/projects/' + site(2).id)) details.push(request.url())
  })
  for (const path of ['/projects', '/projects/new', '/projects/trash']) {
    await page.goto(path)
    await expect(page.getByRole('button', { name: 'Switch project', exact: true })).toBeVisible()
    await expect(page).toHaveURL(path)
  }
  await page.goto('/settings/appearance')
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.getByRole('link', { name: 'Account' }).click()
  await expect(page.getByRole('heading', { name: 'Personal information' })).toBeVisible()
  expect(details).toHaveLength(0)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Site 2')
  expect(details).toHaveLength(1)
})

test('saving, refreshing and returning from Appearance keep the later choice of another tab', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1280, height: 500 })
  await page.goto(settingsPath(2))
  const name = page.getByLabel('Project name')
  await expect(name).toHaveValue('Site 2')
  const other = await context.newPage()
  await other.goto(settingsPath(3))
  await expect(other.getByLabel('Project name')).toHaveValue('Site 3')
  await other.close()
  const endpoint = '/api/projects/' + site(2).id
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: {
        ...site(2),
        name: route.request().method() === 'PUT' ? 'Updated' : 'Refreshed',
      },
    }),
  )
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect(name).toHaveValue('Refreshed')
  await name.fill('Updated')
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('heading', { name: 'Updated' })).toBeVisible()
  await name.fill('Draft')
  await page.evaluate(() => {
    window.scrollTo(0, 120)
  })
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page).toHaveURL('/settings/appearance')
  await page.goBack()
  await expect(profile).toBeFocused()
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120)
  await page.goForward()
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(profile).toBeFocused()
  await expect(name).toHaveValue('Draft')
  await page.keyboard.press('Control+k')
  const search = page.getByRole('searchbox')
  await search.fill('Site 4')
  await search.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(name).toHaveValue('Draft')
  await expect(page).toHaveURL(settingsPath(2))
  await expect(page.getByRole('button', { name: 'Switch project Site 2' })).toBeVisible()
  const home = await context.newPage()
  await home.goto('/')
  await expect(home).toHaveURL(settingsPath(3))
})

test('a failed refresh cannot prune another tab’s choice using the cached list', async ({
  page,
  context,
}) => {
  await page.route('/api/projects', (route) => route.fulfill({ json: [site(2)] }), { times: 1 })
  await page.goto('/projects')
  await expect(page.getByRole('listitem')).toHaveCount(1)
  const other = await context.newPage()
  await other.goto(settingsPath(3))
  await expect(other.getByLabel('Project name')).toHaveValue('Site 3')
  await page.route(
    '/api/projects',
    (route) => route.fulfill({ status: 500, json: { code: 'internal_error' } }),
    { times: 1 },
  )
  await other.getByLabel('Project name').fill('Updated')
  await other.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('alert')).toBeVisible()
  await page.goto('/')
  await expect(page).toHaveURL(settingsPath(3))
})

for (const path of ['/settings/appearance', '/projects']) {
  test(`a new choice from an already open ${path} follows the other tab's visit`, async ({
    page,
    context,
  }) => {
    if (path === '/settings/appearance')
      await page.route('/api/projects', (route) => route.fulfill({ json: [site(2)] }))
    await page.goto(path)
    if (path === '/settings/appearance')
      await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
    else await expect(page.getByRole('listitem')).toHaveCount(50)
    const other = await context.newPage()
    await other.goto(settingsPath(3))
    await expect(other.getByLabel('Project name')).toHaveValue('Site 3')
    if (path === '/settings/appearance')
      await page.getByRole('button', { name: 'Close', exact: true }).click()
    else await page.getByRole('link', { name: /^Site 2\b/ }).click()
    await expect(page.getByLabel('Project name')).toHaveValue('Site 2')
    await other.goto('/')
    await expect(other).toHaveURL(settingsPath(2))
  })
}

test('only the first five distinct stored projects are eligible for home', async ({ page }) => {
  await page.addInitScript(
    (ids) => {
      localStorage.setItem('recentProjects', JSON.stringify(ids))
    },
    [2, 2, 3, 4, 5, 6, 20].map((i) => site(i).id),
  )
  await page.route('/api/projects', (route) => route.fulfill({ json: [site(6), site(20)] }), {
    times: 1,
  })
  await page.goto('/')
  await expect(page.getByLabel('Project name')).toHaveValue('Site 6')
  await page.route('/api/projects', (route) => route.fulfill({ json: [site(20), site(21)] }))
  await page.goto('/')
  await expect(page).toHaveURL('/projects')
  await page.getByRole('button', { name: 'Switch project' }).click()
  await expect(
    page.getByRole('dialog').getByRole('group', { name: 'Recent projects' }),
  ).toHaveCount(0)
})

test('global actions stay beside the project menu as the workspace expands', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/projects/' + site(2).id + '/settings')
  const menu = page.getByRole('complementary')
  const actions = page.getByRole('navigation', { name: 'Workspace' })
  const create = actions.getByRole('link', { name: 'New project' })
  const title = page.getByRole('heading', { name: 'Project settings' })
  await expect(menu.getByRole('button', { name: /Switch project Site 2/ })).toBeVisible()
  await expect(create).toBeVisible()
  const left = (element: typeof menu) => element.evaluate((el) => el.getBoundingClientRect().left)
  const start = await left(title)
  const rail = await left(actions)
  expect(await actions.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(
    await left(menu),
  )
  expect(await menu.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThan(start)
  const toggle = menu.getByRole('button', { name: 'Collapse sidebar' })
  await toggle.press('Enter')
  await expect(menu.getByRole('button', { name: 'Expand sidebar' })).toBeFocused()
  expect(await left(actions)).toBe(rail)
  expect(await left(title)).toBeLessThan(start)
  await create.press('Enter')
  await expect(page).toHaveURL('/projects/new')
  await expect(create).toHaveAttribute('aria-current', 'page')
})

test('the sidebar shortcut preserves keyboard focus on the project picker', async ({ page }) => {
  await page.goto('/projects/' + site(2).id + '/settings')
  const picker = page.getByRole('button', { name: /Switch project Site 2/ })
  await picker.press('Control+Backslash')
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await expect(picker).toBeFocused()
})

test('only the current workspace action is selected on shared project routes', async ({ page }) => {
  await page.goto('/projects')
  const actions = page.getByRole('navigation', { name: 'Workspace' })
  const selected = actions.locator('[aria-current="page"]')
  await expect(selected).toHaveAccessibleName('All projects')
  await actions.getByRole('button', { name: 'Trash' }).click()
  await expect(selected).toHaveAccessibleName(/Trash/)
})

test('resetting appearance preserves the order of recent projects', async ({ page }) => {
  for (const i of [4, 2]) {
    await page.goto('/projects/' + site(i).id + '/settings')
    await expect(page.getByRole('heading', { name: site(i).name })).toBeVisible()
  }
  await page.goto('/settings/appearance')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Switch project' }).click()
  const recent = page
    .getByRole('dialog', { name: 'Switch project' })
    .getByRole('button', { name: /^Site/ })
  await expect(recent.nth(0)).toHaveAccessibleName(/\bSite 2\b/)
  await expect(recent.nth(1)).toHaveAccessibleName(/\bSite 4\b/)
})

for (const count of [1, 5, 6, 50]) {
  test(`quick access keeps the first five positions with ${String(count)} projects`, async ({
    page,
  }) => {
    await page.route('/api/projects', (route) => route.fulfill({ json: sites.slice(0, count) }))
    await page.goto('/projects')
    const rail = page.getByRole('group', { name: 'Quick access' })
    const avatars = rail.getByRole('button')
    await expect(avatars).toHaveCount(Math.min(count, 5))
    await expect(page.getByRole('button', { name: 'Show more projects' })).toHaveCount(
      count > 5 ? 1 : 0,
    )
    const positions = () =>
      avatars.evaluateAll((items) =>
        items.map((item) => {
          const { x, y, width, height } = item.getBoundingClientRect()
          return { x, y, width, height }
        }),
      )
    const before = await positions()
    for (const box of before) {
      expect(box.width).toBeGreaterThanOrEqual(44)
      expect(box.height).toBeGreaterThanOrEqual(44)
    }
    const index = Math.min(4, count - 1)
    const target = avatars.nth(index)
    await expect(target).toHaveAccessibleName(new RegExp(site(index).name))
    await target.press('Enter')
    await expect(page).toHaveURL('/projects/' + site(index).id + '/settings')
    await expect(target).toHaveAttribute('aria-current', 'true')
    expect(await positions()).toEqual(before)
    await expect(page.getByLabel('Project name')).toHaveValue(site(index).name)
    await page.reload()
    await expect(avatars.first()).toHaveAccessibleName(new RegExp(site(index).name))
  })
}

test('search reveals a distant project inline and folding keeps its context', async ({ page }) => {
  await page.goto('/projects/' + site(2).id + '/settings')
  const picker = page.getByRole('button', { name: /Switch project/ })
  const quick = page.getByRole('group', { name: 'Quick access' })
  const workspace = page.getByRole('navigation', { name: 'Workspace' })
  const bounds = await quick.boundingBox()
  const content = await page.getByLabel('Project name').boundingBox()
  await picker.click()
  const search = page.getByRole('searchbox')
  await search.fill('news49')
  await search.press('Enter')
  const last = workspace.getByRole('button', { name: /Site 49/ })
  await expect(last).toBeInViewport({ ratio: 1 })
  await expect(last).toHaveAttribute('aria-current', 'true')
  await expect(page.getByLabel('Project name')).toHaveValue('Site 49')
  expect(await quick.boundingBox()).toEqual(bounds)
  expect(await page.getByLabel('Project name').boundingBox()).toEqual(content)
  await last.press('Escape')
  const more = workspace.getByRole('button', { name: 'Show more projects' })
  await expect(more).toBeFocused()
  await expect(last).toHaveCount(0)
  await expect(quick.locator('[aria-current=true]')).toHaveCount(0)
  await expect(picker).toHaveAccessibleName(/Site 49/)
  await more.press('Space')
  await expect(last).toBeInViewport({ ratio: 1 })
})

test.describe('touch project shortcuts', () => {
  test.use({ hasTouch: true, viewport: { width: 768, height: 768 } })
  for (const motion of ['system', 'personal', 'normal']) {
    test(`the sixth avatar respects ${motion} motion and accepts taps`, async ({ page }) => {
      await page.route('/api/projects', (route) => route.fulfill({ json: sites.slice(0, 6) }))
      if (motion === 'system') await page.emulateMedia({ reducedMotion: 'reduce' })
      if (motion === 'personal')
        await page.addInitScript(() => {
          localStorage.setItem('motion', 'on')
        })
      await page.goto('/projects')
      const workspace = page.getByRole('navigation', { name: 'Workspace' })
      await workspace.getByRole('button', { name: 'Show more projects' }).tap()
      const sixth = workspace.getByRole('button', { name: /Site 5/ })
      await expect(sixth).toBeInViewport({ ratio: 1 })
      if (motion === 'normal') await expect(sixth).not.toHaveCSS('transition-duration', '0s')
      else await expect(sixth).toHaveCSS('transition-duration', '0s')
      await sixth.tap()
      await expect(page.getByLabel('Project name')).toHaveValue('Site 5')
      await workspace.getByRole('button', { name: 'Show fewer projects' }).tap()
      await expect(sixth).toHaveCount(0)
    })
  }
})

test('a hidden picture waits for expansion and a missing picture falls back to the initial', async ({
  page,
}) => {
  const sixth = { ...site(5), has_picture: true }
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: [...sites.slice(0, 5), sixth] }),
  )
  let reads = 0
  await page.route('/api/projects/' + sixth.id + '/picture', (route) => {
    reads++
    return route.fulfill({ status: 404 })
  })
  await page.goto('/projects/' + site(2).id + '/settings')
  const more = page.getByRole('button', { name: 'Show more projects' })
  await more.focus()
  await expect(page.getByRole('tooltip')).toContainText('Show more projects')
  expect(reads).toBe(0)
  await more.press('Enter')
  await expect.poll(() => reads).toBe(1)
  const avatar = page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('button', { name: /Site 5/ })
  await expect(avatar).toHaveText('S')
})

test('retrying the home list opens the last visit after a failed read', async ({ page }) => {
  await page.goto(settingsPath(3))
  await expect(page.getByLabel('Project name')).toHaveValue('Site 3')
  const ready = Promise.withResolvers<undefined>()
  await page.route(
    '/api/projects',
    async (route) => {
      await ready.promise
      await route.fulfill({ status: 500 })
    },
    { times: 1 },
  )
  await page.goto('/')
  await expect(page.getByRole('status')).toHaveText('Loading…')
  ready.resolve(undefined)
  await expect(page.getByRole('alert')).toContainText('The server could not complete the request.')
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page).toHaveURL(settingsPath(3))
  await expect(page.getByLabel('Project name')).toHaveValue('Site 3')
})

test('an empty search can be corrected to distinguish long duplicate names', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const name = 'Orchard'.repeat(14)
  const twins = [site(2), site(3)].map((item) => ({ ...item, name }))
  await page.route('/api/projects', (route) => route.fulfill({ json: twins }))
  await page.goto('/projects')
  await expect(page.getByRole('heading', { name })).toHaveCount(2)
  await page.keyboard.press('Control+k')
  const menu = page.getByRole('dialog', { name: 'Switch project' })
  const search = menu.getByRole('searchbox')
  await search.fill('unmatched')
  await search.press('Enter')
  await expect(menu.getByRole('status')).toHaveText('No matching projects')
  await expect(search).toBeFocused()
  await search.fill('Orchard')
  for (const item of twins) await expect(menu.getByText(item.id)).toBeVisible()
  expect(await menu.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  await search.fill('news3.org')
  await search.press('Enter')
  await expect(page).toHaveURL(settingsPath(3))
})

test('custom order and pins survive Appearance Reset and switching back to Recent', async ({
  page,
}) => {
  await page.goto('/projects')
  const menu = page.getByRole('dialog')
  const picker = page.getByRole('button', { name: 'Switch project' })
  const avatars = page.getByRole('group', { name: 'Quick access' }).getByRole('button')
  await picker.click()
  const custom = menu.getByRole('button', { name: 'Custom order' })
  await custom.click({ timeout: 2000 })
  await menu.getByRole('button', { name: /^Move up Site 3 / }).press('Enter')
  await menu.getByRole('button', { name: /^Pin Site 4 / }).click()
  await page.keyboard.press('Escape')
  await expect(avatars.first()).toHaveAccessibleName(/Site 4 .*Pinned/, { timeout: 1500 })
  await expect(avatars.nth(3)).toHaveAccessibleName(/Site 3 /)
  await page.goto('/settings/appearance')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await page.goto('/projects')
  await expect(avatars.first()).toHaveAccessibleName(/Site 4 .*Pinned/, { timeout: 1500 })
  await expect(avatars.nth(3)).toHaveAccessibleName(/Site 3 /)
  await picker.click()
  await menu.getByRole('button', { name: 'Recent', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(avatars.nth(3)).toHaveAccessibleName(/Site 2 /)
  await picker.click()
  await custom.click()
  await menu.getByRole('button', { name: /^Unpin Site 4 / }).click()
  await page.keyboard.press('Escape')
  await expect(avatars.nth(2)).toHaveAccessibleName(/Site 3 /)
  await expect(avatars.nth(4)).toHaveAccessibleName(/Site 4 /)
})

test('pinning stops at five and keyboard moves stay within each group', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 760 })
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Switch project' }).click()
  const menu = page.getByRole('dialog')
  for (const i of [2, 3, 4, 5, 6]) {
    await menu
      .getByRole('button', { name: new RegExp('^Pin Site ' + String(i) + ' ') })
      .click({ timeout: 1500 })
  }
  await expect(menu.getByText('Unpin a project to pin another.')).toBeVisible()
  await expect(menu.getByRole('button', { name: /^Pin Site 7 / })).toBeDisabled()
  await menu.getByRole('button', { name: 'Custom order' }).click()
  const up = menu.getByRole('button', { name: /^Move up Site 3 / })
  await up.press('Enter')
  await expect(up).toBeDisabled()
  await expect(menu.getByRole('button', { name: /^Move down Site 6 / })).toBeDisabled()
  await expect(menu.getByRole('button', { name: 'Move up Shop ' + site(0).id })).toBeDisabled()
  await menu.getByRole('button', { name: /^Move up Site 7 / }).press('Space')
  await menu.getByRole('button', { name: /^Unpin Site 3 / }).click()
  await expect(menu.getByRole('button', { name: /^Pin Site 7 / })).toBeEnabled()
  await page.keyboard.press('Escape')
  const avatars = page.getByRole('group', { name: 'Quick access' }).getByRole('button')
  await expect(avatars.first()).toHaveAccessibleName(/Site 2 /)
  await expect(avatars.last()).toHaveAccessibleName(new RegExp(site(0).id))
})

test('tabs share the last saved order without switching projects or rewriting history', async ({
  page,
  context,
}) => {
  await page.goto(settingsPath(2))
  await expect(page.getByLabel('Project name')).toHaveValue('Site 2')
  const other = await context.newPage()
  await other.goto(settingsPath(3))
  await expect(other.getByLabel('Project name')).toHaveValue('Site 3')
  await page.keyboard.press('Control+k')
  const menu = page.getByRole('dialog')
  await menu.getByRole('button', { name: 'Custom order' }).click()
  await menu.getByRole('button', { name: /^Pin Site 7 / }).click()
  const otherRail = other.getByRole('group', { name: 'Quick access' }).getByRole('button')
  await expect(otherRail.first()).toHaveAccessibleName(/Site 7 /, { timeout: 1500 })
  await other.keyboard.press('Control+k')
  const second = other.getByRole('dialog')
  await second.getByRole('button', { name: /^Pin Site 8 / }).click()
  await second.getByRole('button', { name: /^Move up Site 8 / }).click()
  await expect(menu.getByRole('button', { name: /^Unpin / }).first()).toHaveAccessibleName(
    /^Unpin Site 8 /,
  )
  await Promise.all([
    menu.getByRole('button', { name: /^Pin Site 9 / }).click(),
    second.getByRole('button', { name: /^Pin Site 10 / }).click(),
  ])
  await expect(page).toHaveURL(settingsPath(2))
  await expect(other).toHaveURL(settingsPath(3))
  await page.goto('/')
  await expect(page).toHaveURL(settingsPath(3))
  await expect(
    page.getByRole('group', { name: 'Quick access' }).getByRole('button').first(),
  ).toHaveAccessibleName(/Site 8 /)
  await page.keyboard.press('Control+k')
  const restored = await menu
    .getByRole('button', { name: /^Unpin / })
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')))
  expect(restored.length).toBeGreaterThan(2)
  await expect
    .poll(() =>
      second
        .getByRole('button', { name: /^Unpin / })
        .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
    )
    .toEqual(restored)
})

test('only a successful list cleans saved pins and appends new and restored projects', async ({
  page,
}) => {
  await page.goto('/projects')
  const stored = {
    custom: true,
    pins: [4, 4, 3, 7].map((i) => site(i).id),
    manual: [3, 2, 2, 4, 7].map((i) => site(i).id),
  }
  await page.evaluate((order) => {
    localStorage.setItem('projectOrder', JSON.stringify(order))
  }, stored)
  const readOrder = () => page.evaluate(() => localStorage.getItem('projectOrder'))
  await page.route('/api/projects', (route) => route.fulfill({ status: 500 }), { times: 1 })
  await page.reload()
  await expect(page.getByRole('alert')).toBeVisible()
  expect(await readOrder()).toBe(JSON.stringify(stored))
  await page.route(
    '/api/projects',
    (route) =>
      route.fulfill({
        json: [site(2), { ...site(3), delete_at: '2028-12-27T09:30:00Z' }, site(4), site(5)],
      }),
    { times: 1 },
  )
  await page.getByRole('button', { name: 'Try again' }).click()
  const avatars = page.getByRole('group', { name: 'Quick access' }).getByRole('button')
  await expect(avatars).toHaveCount(3)
  expect(JSON.parse((await readOrder()) ?? 'null')).toEqual({
    custom: true,
    pins: [site(4).id],
    manual: [2, 4, 5].map((i) => site(i).id),
  })
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: [site(2), site(3), site(4), site(5), site(6)] }),
  )
  await page.reload()
  for (const [index, id] of [4, 2, 5, 3, 6].entries()) {
    await expect(avatars.nth(index)).toHaveAccessibleName(new RegExp('^Site ' + String(id) + ' '))
  }
  await expect(page.getByRole('link', { name: /^Site / }).first()).toHaveAccessibleName(/^Site 2 /)
})

test('read-only storage keeps order edits in the tab and Recent explicitly refreshes the rail', async ({
  page,
}) => {
  await page.goto('/projects')
  const picker = page.getByRole('button', { name: /Switch project/ })
  await picker.click()
  const menu = page.getByRole('dialog')
  await menu.getByRole('button', { name: /^Pin Site 6 / }).click()
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error('Blocked')
    }
  })
  await menu.getByRole('button', { name: /^Unpin Site 6 / }).click()
  await menu.getByRole('button', { name: /^Pin Site 7 / }).click()
  await menu.getByRole('button', { name: 'Custom order' }).click()
  await menu.getByRole('button', { name: /^Site 8 / }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Site 8')
  const avatars = page.getByRole('group', { name: 'Quick access' }).getByRole('button')
  await expect(avatars.first()).toHaveAccessibleName(/Site 7 .*Pinned/)
  await expect(avatars.nth(1)).toHaveAccessibleName(/Shop/)
  await picker.click()
  await menu.getByRole('button', { name: 'Recent', exact: true }).click()
  await page.keyboard.press('Escape')
  await expect(avatars.first()).toHaveAccessibleName(/Site 7 .*Pinned/)
  await expect(avatars.nth(1)).toHaveAccessibleName(/Site 8 /)
})

test('reselecting Recent refreshes both rails without another visit', async ({ page, context }) => {
  await page.goto('/projects')
  const rail = page.getByRole('group', { name: 'Quick access' }).getByRole('button')
  await expect(rail.first()).toHaveAccessibleName(/^Shop /)
  const other = await context.newPage()
  await other.goto('/projects')
  await other.getByRole('button', { name: /Switch project/ }).click()
  const menu = other.getByRole('dialog')
  const refresh = menu.getByRole('button', { name: 'Recent', exact: true })
  await refresh.click()
  await menu.getByRole('button', { name: /^Site 8 / }).click()
  await expect(other.getByLabel('Project name')).toHaveValue('Site 8')
  await expect(rail.first()).toHaveAccessibleName(/^Shop /)
  await other.getByRole('button', { name: /Switch project/ }).click()
  await refresh.click()
  await expect(rail.first()).toHaveAccessibleName(/^Site 8 /)
  await expect(page).toHaveURL('/projects')
  await expect(other).toHaveURL(settingsPath(8))
  expect(
    JSON.parse((await page.evaluate(() => localStorage.getItem('recentProjects'))) ?? 'null'),
  ).toEqual([site(8).id])
})

test('focus follows navigation across the phone boundary and stays in the editor', async ({
  page,
}) => {
  await page.goto(settingsPath(2))
  const phone = () => page.setViewportSize({ width: 767, height: 640 })
  const tablet = () => page.setViewportSize({ width: 768, height: 640 })
  const menu = page.getByRole('button', { name: 'Expand sidebar' })
  const profile = page.getByRole('button', { name: 'Profile' })
  const overview = page.getByRole('button', { name: 'Overview' })
  for (const action of [
    page.getByRole('group', { name: 'Quick access' }).getByRole('button').first(),
    page.getByRole('link', { name: 'New project' }),
    page.getByRole('button', { name: 'Trash' }),
    overview,
  ]) {
    await action.focus()
    await phone()
    await expect(menu).toBeFocused()
    await overview.focus()
    await tablet()
    await expect(menu).toBeFocused()
  }
  await profile.focus()
  await phone()
  await expect(page.getByRole('complementary')).toBeHidden()
  await expect(profile).toBeFocused()
  await tablet()
  await expect(page.getByRole('complementary')).toBeVisible()
  await expect(profile).toBeFocused()
  const editor = page.getByLabel('Project name')
  await editor.fill('Draft')
  await phone()
  await expect(page.getByRole('complementary')).toBeHidden()
  await expect(editor).toBeFocused()
})

test.describe('phone icon hints', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 480 } })
  test('navigation and order controls explain focus and hover without blocking taps', async ({
    page,
  }) => {
    const hint = async (name: string) => {
      const button = page.getByRole('button', { name, exact: true })
      await button.focus()
      const tip = page.getByRole('tooltip')
      await expect(tip).toContainText(name)
      await button.blur()
      await expect(tip).toHaveCount(0)
      await button.hover()
      await expect(tip).toContainText(name)
      await page.mouse.move(2, 2)
      return button
    }
    await page.goto('/settings/appearance')
    const settings = page.getByRole('dialog', { name: 'Settings' })
    await expect(settings.getByRole('button', { name: 'Close' })).toBeFocused()
    await settings.evaluate(async (el) => {
      await Promise.all(el.getAnimations().map((animation) => animation.finished))
    })
    await expect(page.getByRole('tooltip')).toHaveCount(0)
    await page.keyboard.press('Tab')
    await expect(settings.getByRole('link', { name: 'Account' })).toBeFocused()
    await hint('Close')
    await page.goto('/projects')
    await hint('Expand sidebar')
    await hint('Profile')
    await page.getByRole('button', { name: 'Switch project' }).tap()
    await hint('Close')
    const siteName = 'Shop ' + site(0).id
    await (await hint('Pin ' + siteName)).tap()
    await (await hint('Unpin ' + siteName)).tap()
    await page.getByRole('button', { name: 'Custom order' }).tap()
    await hint('Move down ' + siteName)
    await (await hint('Move up Shop ' + site(1).id)).tap()
    await expect(page.getByRole('button', { name: 'Move up Shop ' + site(1).id })).toBeDisabled()
  })
})
