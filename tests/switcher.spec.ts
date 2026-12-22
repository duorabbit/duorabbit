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
test.beforeEach(async ({ page }) => {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: sites }))
  await page.route('/api/projects/*', (route) =>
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
  for (const i of [2, 3, 4, 5, 6, 7]) {
    await page.goto('/projects/' + site(i).id + '/settings')
    await expect(page.getByRole('heading', { name: 'Site ' + String(i) })).toBeVisible()
  }
  await page.keyboard.press('Control+k')
  const menu = page.getByRole('dialog')
  await expect(menu.getByRole('button', { name: /Site/ })).toHaveCount(5, { timeout: 1500 })
  await expect(menu.getByText('Site 2', { exact: true })).toHaveCount(0)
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
  await expect(page.getByText('No projects yet')).toBeVisible()
  await page.keyboard.press('Control+k')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page
    .getByRole('complementary')
    .getByRole('button', { name: 'Create project' })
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
    .getByRole('button', { name: /Site 4 / })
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
test('phone tabs keep reports disabled and return to active settings', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 320, height: 568 })
  const path = '/projects/' + site(2).id + '/settings'
  await page.goto(path)
  const tabs = page.getByRole('navigation', { name: 'Navigation' })
  await expect(tabs.getByRole('button')).toHaveCount(5, { timeout: 2000 })
  for (const name of ['Overview', 'Sources', 'Pages', 'Audience']) {
    await expect(tabs.getByRole('button', { name })).toBeDisabled()
  }
  for (const button of await tabs.getByRole('button').all()) {
    const box = await button.boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(44)
    expect(box?.height).toBeGreaterThanOrEqual(44)
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const settings = tabs.getByRole('button', { name: 'Settings' })
  await expect(settings).toHaveAttribute('aria-current', 'page')
  const menu = page.getByRole('button', { name: 'Expand sidebar' })
  await menu.click()
  await page.getByRole('dialog').getByRole('button', { name: 'All projects' }).click()
  await expect(page).toHaveURL('/projects')
  await settings.click()
  await expect(page).toHaveURL(path)
  await page.setViewportSize({ width: 767, height: 420 })
  await expect(settings).toBeVisible()
  await page.setViewportSize({ width: 768, height: 420 })
  await expect(settings).toBeHidden()
  await expect(
    page.getByRole('complementary').getByRole('button', { name: 'Expand sidebar' }),
  ).toBeVisible()
  await page.setViewportSize({ width: 1200, height: 600 })
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible()
})

test('phone search stays above the on-screen keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Switch project' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByRole('searchbox')).toBeFocused()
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
  for (const label of ['Expand sidebar', 'Switch project', 'All projects', 'Trash']) {
    const trigger = page.getByRole('complementary').getByRole('button', { name: label })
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
