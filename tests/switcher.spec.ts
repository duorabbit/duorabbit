import { expect, test } from '@playwright/test'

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
  await expect(page.getByLabel('Project name')).toBeVisible()
})
