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
  await page.getByRole('radio', { name: 'Compact' }).click()
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(page.getByRole('radio', { name: 'Comfortable' })).toBeChecked()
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
  await expect(page.getByRole('radio', { name: 'Graphite' })).toBeChecked()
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
  await page.getByRole('menuitemradio', { name: 'Graphite' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('radio', { name: 'Graphite' })).toBeChecked()
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(
    page.getByRole('group', { name: 'Theme' }).getByRole('radio', { name: 'System' }),
  ).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Monochrome' })).toBeChecked()
})

test('blocked storage keeps a custom pair and accent in memory across sign out', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('Blocked')
      },
    }),
  )
  await page.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await page.goto('/settings/appearance')
  await page.getByRole('button', { name: 'Custom pair' }).click()
  await page.getByRole('combobox', { name: 'Light theme' }).selectOption({ label: 'Paper' })
  await page.getByRole('combobox', { name: 'Dark theme' }).selectOption({ label: 'Black' })
  await page.getByRole('radio', { name: 'OpenRouter Lime' }).click()
  await page.getByRole('radio', { name: 'Cobalt' }).click()
  await expect(page.getByRole('radio', { name: 'Cobalt' })).toBeChecked()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Profile' }).click()
  const logout = page.getByRole('button', { name: 'Log out' })
  await logout.click()
  await logout.click()
  const submit = page.getByRole('button', { name: 'Sign in', exact: true })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(submit).toHaveCSS('background-color', 'rgb(87, 119, 8)')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 253, 246)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(submit).toHaveCSS('background-color', 'rgb(198, 255, 0)')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(12, 12, 12)')
  await page.getByRole('button', { name: 'Theme' }).press('Enter')
  await expect(page.getByRole('menuitemradio', { name: 'System', checked: true })).toBeFocused()
})

test.describe('touch controls', () => {
  test.use({ hasTouch: true })
  test('System follows both palettes and accent choices fit on one line', async ({ page }) => {
    await page.goto('/settings/appearance')
    const theme = page.getByRole('group', { name: 'Theme' })
    const system = theme.getByRole('radio', { name: 'System' })
    const accents = page.getByRole('group', { name: 'Accent color' }).getByRole('radio')
    await expect(accents).toHaveCount(6)
    await theme.getByRole('radio', { name: 'Graphite' }).tap()
    await system.tap()
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(system).toBeChecked()
      await expect(
        page.getByText('Changes apply immediately to all projects in this browser.'),
      ).toHaveCSS('color', colorScheme === 'light' ? 'rgb(108, 108, 115)' : 'rgb(183, 183, 183)')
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
    await page
      .getByRole('radio', { name: colorScheme === 'light' ? 'Monochrome' : 'OpenRouter Lime' })
      .click()
    for (const [name, canvas, series] of [
      ['Light', '223,226,231', '215,91,24'],
      ['Snow', '243,243,243', '215,91,24'],
      ['Paper', '233,227,216', '215,91,24'],
      ['Graphite', '17,17,17', '255,140,69'],
      ['Black', '0,0,0', '255,140,69'],
      ['Warm', '21,19,16', '255,140,69'],
      ['System', '223,226,231', '255,140,69'],
    ] as const) {
      const png = await theme.getByRole('radio', { name }).screenshot({ animations: 'disabled' })
      const samples = await page.evaluate(async (base64) => {
        const image = new Image()
        image.src = 'data:image/png;base64,' + base64
        await image.decode()
        const context = document.createElement('canvas').getContext('2d')
        if (!context) throw new Error('Canvas unavailable')
        context.canvas.width = image.width
        context.drawImage(image, 0, 0)
        const pixel = (x: number, y: number) =>
          context
            .getImageData(image.width * x, y, 1, 1)
            .data.slice(0, 3)
            .join(',')
        const pixels = context.getImageData(0, 0, image.width, 65).data
        const colors = new Set<string>()
        for (let i = 0; i < pixels.length; i += 4) {
          colors.add(pixels.subarray(i, i + 3).join(','))
        }
        return {
          canvas: pixel(0.2, 5),
          right: pixel(0.8, 5),
          diagonal: [pixel(0.5, 15), pixel(0.5, 63)],
          colors: [...colors],
        }
      }, png.toString('base64'))
      expect(samples.canvas, name).toBe(canvas)
      expect(samples.right, name).toBe(name === 'System' ? '17,17,17' : canvas)
      if (name === 'System') expect(samples.diagonal).toEqual(['255,255,255', '37,37,37'])
      expect(samples.colors, name).toContain(series)
    }
  }
})

test('fixed palettes keep their colors when the system changes', async ({ page }) => {
  await page.goto('/settings/appearance')
  const themes = page.getByRole('group', { name: 'Theme' })
  await expect(themes.getByRole('radio')).toHaveCount(7)
  for (const [name, surface, text] of [
    ['Light', 'rgb(255, 255, 255)', 'rgb(32, 32, 32)'],
    ['Snow', 'rgb(255, 255, 255)', 'rgb(24, 24, 24)'],
    ['Paper', 'rgb(255, 253, 246)', 'rgb(48, 44, 37)'],
    ['Graphite', 'rgb(37, 37, 37)', 'rgb(246, 246, 246)'],
    ['Black', 'rgb(12, 12, 12)', 'rgb(246, 246, 246)'],
    ['Warm', 'rgb(40, 37, 33)', 'rgb(246, 246, 246)'],
  ] as const) {
    const option = themes.getByRole('radio', { name })
    await option.press('Space')
    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme })
      await expect(option).toBeChecked()
      const preview = page.getByRole('group', { name: 'Preview' })
      await expect(preview.getByRole('button')).toHaveCount(0)
      await expect(preview.getByText(name, { exact: true })).toBeVisible()
      await expect(preview.getByText('Visitors')).toHaveCSS('color', text)
      await expect(page.locator('body')).toHaveCSS('background-color', surface)
      await expect(page.locator('body')).toHaveCSS('color', text)
    }
  }
})

test('a new browser starts monochrome and keeps an explicit legacy accent and Light', async ({
  page,
}) => {
  await page.goto('/settings/appearance')
  await expect(page.getByRole('radio', { name: 'Monochrome' })).toBeChecked()
  await page.evaluate(() => {
    localStorage.setItem('theme', 'light')
    localStorage.setItem('accent', 'teal')
  })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.reload()
  await expect(page.getByRole('radio', { name: 'Light' })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Transformative Teal' })).toBeChecked()
})

test('System follows each combination of light and dark palettes', async ({ page }) => {
  await page.goto('/settings/appearance')
  const light = page.getByRole('combobox', { name: 'Light theme' })
  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  await page.getByRole('button', { name: 'Custom pair' }).click()
  for (const [day, text] of [
    ['Light', 'rgb(32, 32, 32)'],
    ['Snow', 'rgb(24, 24, 24)'],
    ['Paper', 'rgb(48, 44, 37)'],
  ] as const) {
    await light.selectOption({ label: day })
    for (const [night, surface] of [
      ['Graphite', 'rgb(37, 37, 37)'],
      ['Black', 'rgb(12, 12, 12)'],
      ['Warm', 'rgb(40, 37, 33)'],
    ] as const) {
      await dark.selectOption({ label: night })
      await page.emulateMedia({ colorScheme: 'light' })
      await expect(page.locator('body')).toHaveCSS('color', text)
      await page.emulateMedia({ colorScheme: 'dark' })
      await expect(page.locator('body')).toHaveCSS('background-color', surface)
    }
  }
})

test('presets set both themes and a custom pair survives a fixed choice and reload', async ({
  page,
}) => {
  await page.goto('/settings/appearance')
  const light = page.getByRole('combobox', { name: 'Light theme' })
  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  for (const [day, night] of [
    ['Snow', 'Black'],
    ['Light', 'Graphite'],
    ['Paper', 'Warm'],
  ] as const) {
    const preset = page.getByRole('button', { name: day + ' ↔ ' + night })
    await preset.click()
    await expect(preset).toHaveAttribute('aria-pressed', 'true')
    await expect(light).toBeHidden()
    const custom = page.getByRole('button', { name: 'Custom pair' })
    await custom.click()
    await expect(custom).toHaveAttribute('aria-pressed', 'true')
    await expect(preset).toHaveAttribute('aria-pressed', 'false')
    await expect(light).toHaveValue(day.toLowerCase())
    await expect(dark).toHaveValue(night.toLowerCase())
  }
  await dark.selectOption({ label: 'Black' })
  const theme = page.getByRole('group', { name: 'Theme', exact: true })
  await page.getByRole('button', { name: 'Day', exact: true }).click()
  await theme.getByRole('radio', { name: 'Snow' }).press('Space')
  await page.reload()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(theme.getByRole('radio', { name: 'Snow' })).toBeChecked()
  await theme.getByRole('radio', { name: 'System' }).press('Space')
  await expect(page.getByRole('button', { name: 'Night' })).toHaveAttribute('aria-pressed', 'true')
  await expect(light).toHaveValue('paper')
  await expect(dark).toHaveValue('black')
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(12, 12, 12)')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(255, 253, 246)')
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('button', { name: 'Theme System' }).press('Enter')
  await expect(page.getByRole('menuitemradio', { name: 'System', checked: true })).toBeFocused()
})

test('Reset replaces a custom pair and legacy preferences after reload', async ({ page }) => {
  await page.goto('/settings/appearance')
  await page.evaluate(() => {
    Object.assign(localStorage, {
      theme: 'system',
      lightTheme: 'paper',
      darkTheme: 'unknown',
      accent: 'teal',
      sidebar: 'classic',
      density: 'compact',
      motion: 'on',
      font: 'inter',
      chartLabels: 'manrope',
      chartNumbers: 'same',
    })
  })
  await page.reload()
  const light = page.getByRole('combobox', { name: 'Light theme' })
  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  await expect(light).toHaveValue('paper')
  await expect(dark).toHaveValue('graphite')
  for (const name of ['Transformative Teal', 'Classic', 'Compact', 'On']) {
    await expect(page.getByRole('radio', { name, exact: true })).toBeChecked()
  }
  await dark.selectOption({ label: 'Black' })
  await page.getByRole('button', { name: 'Customize' }).click()
  const font = page.getByRole('combobox', { name: 'Interface font' })
  const labels = page.getByRole('combobox', { name: 'Labels' })
  const numbers = page.getByRole('combobox', { name: 'Numbers' })
  await expect(font).toHaveValue('inter')
  await expect(labels).toHaveValue('manrope')
  await expect(numbers).toHaveValue('same')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Light ↔ Graphite' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await page.getByRole('button', { name: 'Custom pair' }).click()
  await expect(light).toHaveValue('light')
  await expect(dark).toHaveValue('graphite')
  for (const name of ['Monochrome', 'Floating', 'Comfortable']) {
    await expect(page.getByRole('radio', { name })).toBeChecked()
  }
  for (const name of ['Reduce motion', 'Theme']) {
    await expect(
      page.getByRole('group', { name, exact: true }).getByRole('radio', { name: 'System' }),
    ).toBeChecked()
  }
  await page.getByRole('button', { name: 'Customize' }).click()
  await expect(font).toHaveValue('geist')
  await expect(labels).toHaveValue('font')
  await expect(numbers).toHaveValue('auto')
})

test('read-only storage keeps theme edits and Reset in the current tab', async ({ page }) => {
  await page.goto('/settings/appearance')
  // A direct visit briefly replaces the current history entry with the projects page.
  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  await expect(page.getByRole('button', { name: 'Custom pair' })).toBeVisible()
  await page.evaluate(() => {
    Object.assign(localStorage, {
      lightTheme: 'snow',
      darkTheme: 'warm',
      accent: 'teal',
      sidebar: 'classic',
    })
  })
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('Read only', 'QuotaExceededError')
    }
  })
  await page.reload()
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(40, 37, 33)')
  await page.getByRole('radio', { name: 'Cobalt' }).click()
  await dark.selectOption({ label: 'Black' })
  await expect(page.getByRole('radio', { name: 'Cobalt' })).toBeChecked()
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(12, 12, 12)')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await page.getByRole('link', { name: 'Account', exact: true }).click()
  await page.getByRole('link', { name: 'Appearance' }).click()
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(37, 37, 37)')
  await expect(page.getByRole('button', { name: 'Light ↔ Graphite' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('radio', { name: 'Monochrome' })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Floating' })).toBeChecked()
})

test('preview follows the device until a side is chosen and never changes the actual theme', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/settings/appearance')
  const preview = page.getByRole('group', { name: 'Preview' })
  const day = preview.getByRole('button', { name: 'Day' })
  const night = preview.getByRole('button', { name: 'Night' })
  const sample = preview.getByText('Visitors')
  const custom = page.getByRole('button', { name: 'Custom pair' })
  const light = page.getByRole('combobox', { name: 'Light theme' })
  const dark = page.getByRole('combobox', { name: 'Dark theme' })
  await expect(night).toHaveAttribute('aria-pressed', 'true')
  await expect(sample).toHaveCSS('color', 'rgb(246, 246, 246)')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(day).toHaveAttribute('aria-pressed', 'true')
  await night.press('Space')
  await expect(sample).toHaveCSS('color', 'rgb(246, 246, 246)')
  await expect(page.locator('body')).toHaveCSS('color', 'rgb(32, 32, 32)')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(night).toHaveAttribute('aria-pressed', 'true')
  await custom.click()
  await expect(day).toHaveAttribute('aria-pressed', 'true')
  await dark.selectOption('black')
  await expect(night).toHaveAttribute('aria-pressed', 'true')
  await expect(preview.getByText('Black')).toBeVisible()
  await light.selectOption('snow')
  await expect(sample).toHaveCSS('color', 'rgb(24, 24, 24)')
  await expect(custom).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'Snow ↔ Black' })).toHaveAttribute(
    'aria-pressed',
    'false',
  )
  await dark.selectOption('warm')
  await expect(preview.getByText('Warm')).toBeVisible()
  await day.click()
  await night.click()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await page.getByRole('button', { name: 'Profile' }).click()
  await expect(page.getByRole('button', { name: 'Theme System' })).toBeVisible()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(day).toHaveAttribute('aria-pressed', 'true')
  await expect(light).toHaveValue('snow')
  await expect(dark).toHaveValue('warm')
  await night.click()
  await page.getByRole('button', { name: 'Paper ↔ Warm' }).click()
  await expect(sample).toHaveCSS('color', 'rgb(48, 44, 37)')
  await night.click()
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await expect(sample).toHaveCSS('color', 'rgb(32, 32, 32)')
  await expect(day).toHaveAttribute('aria-pressed', 'true')
})

test('Data color is remembered independently of the accent until reset', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/settings/appearance')
  const colors = page.getByRole('group', { name: 'Data color' })
  const selected = async (name: string) => {
    await expect(colors.getByRole('radio', { name })).toBeChecked()
    await expect(colors.getByText(name, { exact: true })).toBeVisible()
  }
  await selected('Tangerine')
  await colors.getByRole('radio', { name: 'Cobalt' }).press('Space')
  await expect(page.getByRole('radio', { name: 'Monochrome' })).toBeChecked()
  await page.getByRole('radio', { name: 'Cloudflare Orange' }).click()
  await page.reload()
  await selected('Cobalt')
  const preview = page.getByRole('group', { name: 'Preview' })
  await preview.getByRole('button', { name: 'Night' }).click()
  await expect(preview.locator('circle').first()).toHaveCSS('fill', 'rgb(139, 182, 255)')
  await page.getByRole('radio', { name: 'Monochrome' }).click()
  await expect(preview.locator('circle').first()).toHaveCSS('fill', 'rgb(139, 182, 255)')
  await page.getByRole('radio', { name: 'Cloudflare Orange' }).click()
  await page.evaluate(() => {
    localStorage.setItem('dataColor', 'unknown')
  })
  await page.reload()
  await selected('Tangerine')
  await expect(page.getByRole('radio', { name: 'Cloudflare Orange' })).toBeChecked()
  await colors.getByRole('radio', { name: 'Turquoise' }).click()
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await page.reload()
  await selected('Tangerine')
})

test('arrow keys move the focus, check mark and name together across data colors', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/settings/appearance')
  const colors = page.getByRole('group', { name: 'Data color' })
  await colors.getByRole('radio', { name: 'Tangerine' }).focus()
  for (const name of ['Violet', 'Cobalt', 'Turquoise', 'Tangerine']) {
    await page.keyboard.press('ArrowRight')
    const selected = colors.getByRole('radio', { name, checked: true })
    await expect(selected).toBeFocused()
    const swatch = colors.locator('label').filter({ has: page.getByRole('radio', { name }) })
    await expect(swatch).not.toHaveCSS('outline-style', 'none')
    await expect(swatch.locator('svg')).toBeVisible()
    await expect(colors.locator('svg')).toHaveCount(1)
    await expect(colors.getByText(name, { exact: true })).toBeInViewport({ ratio: 1 })
  }
})

test('each palette shows the chosen series and the same three-quarter share', async ({ page }) => {
  await page.goto('/settings/appearance')
  const colors = page.getByRole('group', { name: 'Data color' })
  const themes = page.getByRole('group', { name: 'Theme' })
  const preview = page.getByRole('group', { name: 'Preview' })
  const series = (name: string) =>
    themes
      .locator('label')
      .filter({ has: page.getByRole('radio', { name, exact: true }) })
      .locator('.primary-series')
  for (const [color, light, dark] of [
    ['Tangerine', 'rgb(215, 91, 24)', 'rgb(255, 140, 69)'],
    ['Violet', 'rgb(103, 82, 227)', 'rgb(184, 161, 255)'],
    ['Cobalt', 'rgb(36, 91, 219)', 'rgb(139, 182, 255)'],
    ['Turquoise', 'rgb(7, 135, 126)', 'rgb(72, 223, 197)'],
  ] as const) {
    await colors.getByRole('radio', { name: color }).press('Space')
    const system = series('System')
    await expect(system).toHaveCount(2)
    await expect(system.first()).toHaveCSS('stroke', light)
    await expect(system.last()).toHaveCSS('stroke', dark)
    for (const [name, shade] of [
      ['Light', light],
      ['Snow', light],
      ['Paper', light],
      ['Graphite', dark],
      ['Black', dark],
      ['Warm', dark],
    ] as const) {
      await expect(series(name)).toHaveCSS('stroke', shade)
      await themes.getByRole('radio', { name }).press('Space')
      await expect(preview.getByText('75%')).toBeVisible()
      await expect(preview.getByText('24,863')).toBeVisible()
      const dots = await preview.locator('circle').evaluateAll((items) =>
        items.map((dot) => ({
          x: dot.getBoundingClientRect().x,
          y: dot.getBoundingClientRect().y,
          fill: getComputedStyle(dot).fill,
        })),
      )
      expect(dots).toHaveLength(96)
      const columns = [...new Set(dots.map((dot) => dot.x))].sort((a, b) => a - b)
      expect(columns).toHaveLength(24)
      const neutral = dots.find((dot) => dot.x === columns[23])?.fill
      expect(neutral).not.toBe(shade)
      for (const [index, x] of columns.entries()) {
        const column = dots.filter((dot) => dot.x === x)
        expect(new Set(column.map((dot) => dot.y)).size).toBe(4)
        expect(column.every((dot) => dot.fill === (index < 18 ? shade : neutral))).toBe(true)
      }
    }
  }
})

test('Reset overwrites unreadable preferences when writes still work', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', 'yes')
    localStorage.setItem('lightTheme', 'snow')
    localStorage.setItem('darkTheme', 'warm')
    localStorage.setItem('dataColor', 'cobalt')
    localStorage.setItem('font', 'inter')
    localStorage.setItem('chartLabels', 'manrope')
    localStorage.setItem('chartNumbers', 'same')
    Storage.prototype.getItem = () => {
      throw new Error('Read blocked')
    }
  })
  await page.goto('/settings/appearance')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Light ↔ Graphite' })).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  await expect(page.getByRole('radio', { name: 'Tangerine' })).toBeChecked()
  await expect(page.getByRole('combobox', { name: 'Interface font' })).toHaveValue('geist')
  await page.getByRole('button', { name: 'Customize' }).click()
  await expect(page.getByRole('combobox', { name: 'Labels' })).toHaveValue('font')
  await expect(page.getByRole('combobox', { name: 'Numbers' })).toHaveValue('auto')
})
