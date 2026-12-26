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
  await expect(page.getByRole('radio', { name: 'Floating' })).toBeChecked()
  await page.getByRole('radio', { name: 'Classic' }).press('Space')
  await expect(background).toHaveCSS('box-shadow', 'none')
  await page.getByRole('radio', { name: 'Floating' }).press('Space')
  await expect(background).not.toHaveCSS('box-shadow', 'none')
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Floating' })).toBeChecked()
  await page.goto('/projects?view=all')
  const sidebar = page.getByRole('complementary')
  await expect(page.getByRole('main')).toHaveCSS('background-color', 'rgb(223, 226, 231)')
  await expect(sidebar).toHaveCSS('background-color', 'rgb(248, 248, 249)')
  await expect(sidebar).toHaveCSS('border-radius', '12px')
  await expect(page.getByRole('button', { name: 'New project' })).toHaveCSS('border-radius', '7px')
  await expect(sidebar).not.toHaveCSS('box-shadow', 'none')
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await page.goto('/settings/appearance')
  await page.getByRole('radio', { name: 'Compact' }).press('Space')
  await page.goto('/projects?view=all')
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await page.setViewportSize({ width: 320, height: 640 })
  await expect(sidebar).toHaveCount(0)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(sidebar).not.toHaveCSS('box-shadow', 'none')
  await expect(sidebar.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await page.goto('/settings/appearance')
  await page.getByRole('radio', { name: 'Classic' }).press('Space')
  await page.reload()
  await expect(background).toHaveCSS('box-shadow', 'none')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(background).not.toHaveCSS('box-shadow', 'none')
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

test('the project form fits more fields in compact density while keeping controls readable', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  let comfortable = 0
  for (const density of ['Comfortable', 'Compact']) {
    await page.goto('/settings/appearance')
    const option = page.getByRole('radio', { name: density })
    await option.press('Space')
    await expect(option).toBeChecked()
    await page.goto('/projects/new')
    const field = page.getByLabel('Project name')
    const zone = page.getByRole('button', { name: 'Time zone' })
    await expect(field).toHaveCSS('font-size', '14px')
    await expect(field).toHaveCSS('line-height', '20px')
    await expect(page.getByText('Project name', { exact: true })).toHaveCSS('line-height', '18px')
    await expect(page.getByText(/Each reporting day/)).toHaveCSS('line-height', '16px')
    for (const target of [
      field,
      zone,
      page.getByText('Allow all domains', { exact: true }),
      page.getByRole('button', { name: 'Create project' }),
    ]) {
      await expect(target).toBeVisible()
      const rect = await target.boundingBox()
      expect(rect?.height).toBeGreaterThanOrEqual(44)
      expect(rect?.width).toBeGreaterThanOrEqual(44)
    }
    const distance =
      (await zone.evaluate((el) => el.getBoundingClientRect().top)) -
      (await field.evaluate((el) => el.getBoundingClientRect().bottom))
    if (density === 'Comfortable') comfortable = distance
    else expect(distance).toBeLessThan(comfortable)
  }
})

test('narrow Appearance rows place controls below their labels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/settings/appearance')
  await page.getByRole('button', { name: 'Customize' }).click()
  for (const name of [
    'Accent color',
    'Data color',
    'Sidebar style',
    'Interface density',
    'Reduce motion',
  ]) {
    const row = page.getByRole('group', { name, exact: true })
    const bottom = await row
      .getByText(name, { exact: true })
      .evaluate((el) => el.getBoundingClientRect().bottom)
    const top = await row
      .getByRole('radio')
      .first()
      .evaluate((el) => el.getBoundingClientRect().top)
    expect(top, name).toBeGreaterThan(bottom)
  }
  await page.setViewportSize({ width: 320, height: 640 })
  await page.getByRole('combobox', { name: 'Labels' }).selectOption('manrope')
  await page.getByRole('group', { name: 'Preview' }).evaluate((el) => {
    el.scrollIntoView({ block: 'start' })
  })
  await page.getByRole('radio', { name: 'On', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toBeInViewport()
  await expect(page.getByRole('button', { name: 'Reset to defaults' })).toBeInViewport()
})
