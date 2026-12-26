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
  const customize = page.getByRole('button', { name: 'Customize' })
  await customize.click()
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
  const customize = page.getByRole('button', { name: 'Customize' })
  await customize.click()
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
  await customize.click()
  await pair('Inter', 'Roboto Mono')
  await expect(page.getByRole('heading', { name: 'Appearance' })).toHaveCSS(
    'font-family',
    /Manrope/,
  )
  await choose('Numbers', 'Same as labels')
  await page.reload()
  await customize.click()
  await choose('Labels', 'DM Sans')
  await pair('DM Sans', 'DM Sans')
  await choose('Numbers', 'JetBrains Mono')
  await page.getByRole('radio', { name: 'Graphite' }).press('Space')
  await choose('Labels', 'Interface font')
  await choose('Interface font', 'Inter')
  await page.reload()
  await customize.click()
  await pair('Inter', 'JetBrains Mono')
  await choose('Numbers', 'Auto')
  await page.reload()
  await customize.click()
  await choose('Interface font', 'Manrope')
  await pair('Manrope', 'JetBrains Mono')
  await choose('Labels', 'Inter')
  await choose('Numbers', 'DM Sans')
  await page.getByRole('button', { name: 'Reset to defaults' }).click()
  await page.reload()
  await customize.click()
  await pair('Geist', 'Geist Mono')
  await choose('Interface font', 'Inter')
  await pair('Inter', 'Roboto Mono')
})

test('Customize keeps the selected chart fonts while collapsed', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 })
  await page.goto('/settings/appearance')
  const customize = page.getByRole('button', { name: 'Customize' })
  await expect(customize).toHaveAttribute('aria-expanded', 'false')
  const preview = page.getByRole('group', { name: 'Preview' })
  const checkExample = async (labelFont: string, numberFont: string) => {
    await expect(preview).toHaveCount(1)
    const caption = page.getByText('Visitors', { exact: true })
    await expect(caption).toBeVisible()
    await expect(caption).toHaveCSS('font-family', new RegExp(labelFont + ' Variable'))
    for (const value of ['24,863', '75%']) {
      const number = page.getByText(value, { exact: true })
      await expect(number).toBeVisible()
      await expect(number).toHaveCSS('font-family', new RegExp(numberFont + ' Variable'))
      await expect(number).toHaveCSS('font-variant-numeric', /lining-nums tabular-nums/)
    }
    const fills = await preview
      .locator('circle')
      .evaluateAll((dots) => dots.map((dot) => getComputedStyle(dot).fill))
    expect(fills).toHaveLength(96)
    expect(fills.filter((fill) => fill === 'rgb(215, 91, 24)')).toHaveLength(72)
  }
  await checkExample('Geist', 'Geist Mono')
  const labels = page.getByRole('combobox', { name: 'Labels' })
  await expect(labels).toBeHidden()
  await customize.press('Enter')
  await labels.selectOption({ label: 'Plus Jakarta Sans' })
  await page.getByRole('combobox', { name: 'Numbers' }).selectOption({ label: 'Inter' })
  await checkExample('Plus Jakarta Sans', 'Inter')
  await customize.press('Space')
  await expect(labels).toBeHidden()
  await checkExample('Plus Jakarta Sans', 'Inter')
  await customize.click()
  await expect(customize).toHaveAttribute('aria-expanded', 'true')
  await checkExample('Plus Jakarta Sans', 'Inter')
  await page.getByRole('link', { name: 'Account', exact: true }).click()
  await page.getByRole('link', { name: 'Appearance' }).click()
  await expect(labels).toBeHidden()
  await checkExample('Plus Jakarta Sans', 'Inter')
})

test('Appearance uses the dashboard type scale for headings, labels and key numbers', async ({
  page,
}) => {
  await page.goto('/settings/appearance')
  await page.getByRole('button', { name: 'Customize' }).click()
  for (const [element, size, height] of [
    [page.getByRole('heading', { name: 'Appearance' }), '18px', '24px'],
    [page.getByRole('button', { name: 'Customize' }), '13px', '18px'],
    [page.getByText('24,863'), '32px', '38px'],
  ] as const) {
    await expect(element).toHaveCSS('font-size', size)
    await expect(element).toHaveCSS('line-height', height)
  }
})
