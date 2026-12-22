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

test('personal settings replace navigation and return to the draft at its scroll position', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 400 })
  await page.goto('/projects?view=all')
  await page.getByRole('button', { name: 'New project' }).click()
  const name = page.getByLabel('Project name')
  await name.fill('Unpublished')
  // The form can accept input before navigation finishes scrolling the new page to the top.
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.evaluate(() => {
    window.scrollTo(0, 120)
  })
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).press('Enter')
  await expect(page).toHaveURL(/\/settings\/appearance$/)
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Customize' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Profile' })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page).toHaveURL(/\/projects\/new$/)
  await expect(name).toHaveValue('Unpublished')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120)
})

test('a direct visit keeps the old theme and shares persistent preferences with the profile', async ({
  page,
}) => {
  await page.goto('/projects')
  await page.evaluate(() => {
    localStorage.setItem('theme', 'dark')
  })
  await page.goto('/settings')
  await expect(page).toHaveURL(/\/settings\/appearance$/)
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked()
  await page.getByRole('radio', { name: 'Light' }).press('Space')
  await page.getByRole('radio', { name: 'Cloudflare Orange' }).press('Space')
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Cloudflare Orange' })).toBeChecked()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  const create = page.getByRole('button', { name: 'New project' })
  await expect(create).toHaveCSS('background-color', 'rgb(194, 77, 6)')
  await expect(create).toHaveCSS('color', 'rgb(255, 255, 255)')
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('button', { name: 'Theme Light' }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Light' })).toBeChecked()
  await page.getByRole('menuitemradio', { name: 'Dark' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('radio', { name: 'Dark' })).toBeChecked()
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(
    page.getByRole('group', { name: 'Theme' }).getByRole('radio', { name: 'System' }),
  ).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Transformative Teal' })).toBeChecked()
})

test('blocked storage keeps the selected accent in memory across sign out', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('Blocked')
      },
    }),
  )
  await page.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await page.goto('/settings/appearance')
  await page.getByRole('radio', { name: 'OpenRouter Lime' }).click()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Profile' }).click()
  const logout = page.getByRole('button', { name: 'Log out' })
  await logout.click()
  await logout.click()
  const submit = page.getByRole('button', { name: 'Sign in', exact: true })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(submit).toHaveCSS('background-color', 'rgb(87, 119, 8)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(submit).toHaveCSS('background-color', 'rgb(198, 255, 0)')
})

test.describe('touch controls', () => {
  test.use({ hasTouch: true })
  test('System follows both palettes and accent choices fit on one line', async ({ page }) => {
    await page.goto('/settings/appearance')
    const theme = page.getByRole('group', { name: 'Theme' })
    const system = theme.getByRole('radio', { name: 'System' })
    const accents = page.getByRole('group', { name: 'Accent color' }).getByRole('radio')
    await expect(accents).toHaveCount(6)
    await theme.getByRole('radio', { name: 'Dark' }).tap()
    await system.tap()
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(system).toBeChecked()
      await expect(
        page.getByText('Changes apply immediately to all projects in this browser.'),
      ).toHaveCSS('color', colorScheme === 'light' ? 'rgb(102, 108, 120)' : 'rgb(167, 172, 184)')
    }
    await page.getByRole('button', { name: 'Customize' }).tap()
    for (const width of [320, 767, 768]) {
      await page.setViewportSize({ width, height: 640 })
      const boxes = await accents.evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect()),
      )
      expect(
        boxes.every(
          (box) =>
            box.y === boxes[0]?.y &&
            box.width >= 44 &&
            box.height >= 44 &&
            box.left >= 0 &&
            box.right <= width,
        ),
      ).toBe(true)
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    await accents.last().tap()
    await expect(accents.last()).toBeChecked()
  })
})

test('theme thumbnails show their own palettes in both system modes', async ({ page }) => {
  await page.goto('/settings/appearance')
  const theme = page.getByRole('group', { name: 'Theme' })
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    for (const name of ['Light', 'Dark', 'System']) {
      const png = await theme.getByRole('radio', { name }).screenshot({ animations: 'disabled' })
      const samples = await page.evaluate(async (base64) => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + base64
        await image.decode()
        const context = document.createElement('canvas').getContext('2d')
        if (!context) throw new Error('Canvas unavailable')
        context.drawImage(image, 0, 0)
        const palette = (x: number, y: number) => {
          const [red = 0] = context.getImageData(image.width * x, y, 1, 1).data
          return red > 128 ? 'Light' : 'Dark'
        }
        // The diagonal crosses the midpoint between the top and bottom rows.
        return [palette(0.2, 15), palette(0.5, 15), palette(0.5, 57), palette(0.8, 15)]
      }, png.toString('base64'))
      expect(samples, colorScheme + ' mode, ' + name).toEqual(
        name === 'System' ? ['Light', 'Light', 'Dark', 'Dark'] : [name, name, name, name],
      )
    }
  }
})
