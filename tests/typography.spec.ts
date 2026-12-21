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

test('Auto pairs chart numbers with each interface font', async ({ page }) => {
  await page.goto('/settings/appearance')
  const picker = page.getByRole('combobox', { name: 'Interface font' })
  await expect(picker).toHaveValue('geist')
  for (const [labels, numbers] of [
    ['Geist', 'Geist Mono'],
    ['Inter', 'Roboto Mono'],
    ['Manrope', 'JetBrains Mono'],
    ['Plus Jakarta Sans', 'Geist Mono'],
    ['DM Sans', 'Roboto Mono'],
    ['System', 'System'],
  ] as const) {
    await picker.selectOption({ label: labels })
    await expect(page.getByText(`${labels} labels · ${numbers} numbers`)).toBeVisible()
    for (const [element, font] of [
      [page.getByRole('heading', { name: 'Appearance' }), labels],
      [page.getByText('Visitors', { exact: true }), labels],
      [page.getByText('24,863'), numbers],
    ] as const) {
      const family = font === 'System' ? 'system-ui' : `"${font} Variable"`
      await expect(element).toHaveCSS('font-family', new RegExp('^' + family))
      if (font !== 'System')
        expect(
          await element.evaluate(async (el) => {
            const style = getComputedStyle(el)
            return (
              await document.fonts.load(
                `${style.fontWeight} 14px ${style.fontFamily}`,
                el.textContent,
              )
            ).length
          }),
        ).toBeGreaterThan(0)
    }
  }
})

test('chart overrides and automatic modes survive reloads until reset', async ({ page }) => {
  await page.goto('/settings/appearance')
  const picker = (name: string) => page.getByRole('combobox', { name, exact: true })
  const choose = (name: string, label: string) => picker(name).selectOption({ label })
  const pair = async (labels: string, numbers: string) => {
    await expect(page.getByText(`${labels} labels · ${numbers} numbers`)).toBeVisible()
    await expect(page.getByText('Visitors', { exact: true })).toHaveCSS(
      'font-family',
      new RegExp(labels),
    )
    await expect(page.getByText('24,863')).toHaveCSS('font-family', new RegExp(numbers))
  }
  await expect(picker('Labels')).toBeVisible()
  await choose('Labels', 'Inter')
  await choose('Interface font', 'Manrope')
  await page.reload()
  await pair('Inter', 'Roboto Mono')
  await expect(page.getByRole('heading', { name: 'Appearance' })).toHaveCSS(
    'font-family',
    /Manrope/,
  )
  await choose('Numbers', 'Same as labels')
  await page.reload()
  await choose('Labels', 'DM Sans')
  await pair('DM Sans', 'DM Sans')
  await choose('Numbers', 'JetBrains Mono')
  await page.getByRole('radio', { name: 'Dark' }).press('Space')
  await choose('Labels', 'Interface font')
  await choose('Interface font', 'Inter')
  await page.reload()
  await pair('Inter', 'JetBrains Mono')
  await choose('Numbers', 'Auto')
  await page.reload()
  await choose('Interface font', 'Manrope')
  await pair('Manrope', 'JetBrains Mono')
  await choose('Labels', 'Inter')
  await choose('Numbers', 'DM Sans')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await page.reload()
  await pair('Geist', 'Geist Mono')
  await choose('Interface font', 'Inter')
  await pair('Inter', 'Roboto Mono')
})

test('narrow preview separates dates and categories from tabular values', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/settings/appearance')
  await page.getByRole('combobox', { name: 'Labels' }).selectOption({ label: 'Plus Jakarta Sans' })
  await page.getByRole('combobox', { name: 'Numbers' }).selectOption({ label: 'Inter' })
  const preview = page.getByRole('figure')
  await expect(preview.getByText('Dec', { exact: true })).toHaveCSS(
    'font-family',
    /Plus Jakarta Sans/,
  )
  await expect(preview.getByText('Social networks and communities')).toHaveCSS(
    'font-family',
    /Plus Jakarta Sans/,
  )
  for (const value of ['1', '7', '38.2%', '9,050', '2,117']) {
    const number = preview.getByText(value, { exact: true })
    await expect(number).toHaveCSS('font-family', /Inter Variable/)
    await expect(number).toHaveCSS('font-variant-numeric', /lining-nums tabular-nums/)
  }
  const width = (value: string) =>
    preview.getByText(value, { exact: true }).evaluate(async (el) => {
      await document.fonts.ready
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().width
    })
  expect(await width('9,050')).toBe(await width('2,117'))
  await page.getByRole('radio', { name: 'Dark' }).press('Space')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
