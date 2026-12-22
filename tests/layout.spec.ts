import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('/api/**', (route) => {
    const data: Record<string, unknown> = {
      '/api/setup': { needed: false },
      '/api/me': { email: 'owner@example.org' },
      '/api/projects': [],
    }
    const json = data[new URL(route.request().url()).pathname]
    if (route.request().method() !== 'GET' || !json) throw new Error('Unexpected API request')
    return route.fulfill({ json })
  })
})

test('floating sidebars follow the user across screen sizes independently of collapse', async ({
  page,
}) => {
  await page.goto('/settings/appearance')
  const background = page.getByRole('complementary', { includeHidden: true })
  await expect(background).toHaveCSS('box-shadow', 'none')
  await page.getByRole('radio', { name: 'Floating' }).press('Space')
  await expect(background).not.toHaveCSS('box-shadow', 'none')
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Floating' })).toBeChecked()
  await page.goto('/projects?view=all')
  const sidebar = page.getByRole('complementary')
  await expect(sidebar).not.toHaveCSS('box-shadow', 'none')
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(sidebar).toHaveCount(0)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(sidebar).not.toHaveCSS('box-shadow', 'none')
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await page.goto('/settings/appearance')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(background).toHaveCSS('box-shadow', 'none')
  await page.goto('/projects?view=all')
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
})

test('compact spacing shortens settings rows without reducing type or touch targets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/settings/appearance')
  const row = page.getByRole('group', { name: 'Interface density' })
  const height = () => row.evaluate((el) => el.clientHeight)
  const initial = await height()
  const font = await row.evaluate((el) => getComputedStyle(el).fontSize)
  const compact = page.getByRole('radio', { name: 'Compact' })
  await compact.press('Space')
  await expect.poll(height).toBeLessThan(initial)
  await expect(row).toHaveCSS('font-size', font)
  expect(await compact.evaluate((el) => el.clientHeight)).toBeGreaterThanOrEqual(44)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.reload()
  await expect(compact).toBeChecked()
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect.poll(height).toBe(initial)
})

test('motion follows the device unless always reduced', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' })
  await page.goto('/settings/appearance')
  const reset = page.getByRole('button', { name: 'Reset to defaults' })
  await expect(reset).not.toHaveCSS('transition-duration', '0s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(reset).toHaveCSS('transition-duration', '0s')
  await page.getByRole('radio', { name: 'On', exact: true }).press('Space')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await expect(reset).toHaveCSS('transition-duration', '0s')
  await page.reload()
  await expect(reset).toHaveCSS('transition-duration', '0s')
  await reset.click()
  await expect(reset).not.toHaveCSS('transition-duration', '0s')
})
