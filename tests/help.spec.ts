import { expect, test, type Locator } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  await page.route('/api/**', (route) => {
    const data: Record<string, unknown> = {
      '/api/setup': { needed: false },
      '/api/me': { email: 'owner@example.org' },
      '/api/projects': [],
      '/api/version': { version: 'dev' },
    }
    const json = data[new URL(route.request().url()).pathname]
    if (route.request().method() !== 'GET' || !json) throw new Error('Unexpected API request')
    return route.fulfill({ json })
  })
})

test('Help offers public links in keyboard order and returns focus to Help', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Profile' }).press('Enter')
  const help = page.getByRole('button', { name: 'Help' })
  await help.press('ArrowRight')
  const menu = page.getByRole('menu', { name: 'Help' })
  const links = menu.getByRole('menuitem')
  await expect(links).toHaveText([
    'Release notes',
    'GitHub',
    'Community discussions',
    'Report a bug',
  ])
  for (const path of ['/releases', '', '/discussions', '/issues/new']) {
    await expect(menu.locator(':focus')).toHaveAttribute(
      'href',
      'https://github.com/duorabbit/duorabbit' + path,
    )
    await page.keyboard.press('ArrowDown')
  }
  await page.keyboard.press('ArrowUp')
  await expect(links.last()).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(help).toBeFocused()
  await expect(menu).toBeHidden()
})

test('a Help link opens a new tab and returns focus to Profile', async ({ page, context }) => {
  await context.route('https://**', (route) => route.fulfill({ body: 'Intercepted' }))
  await page.goto('/')
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.click()
  await page.getByRole('button', { name: 'Help' }).click()
  const popup = page.waitForEvent('popup')
  await page.getByRole('menuitem', { name: 'GitHub' }).click()
  const tab = await popup
  await expect(tab).toHaveURL('https://github.com/duorabbit/duorabbit')
  await tab.close()
  await expect(page.getByRole('menu', { name: 'Help' })).toBeHidden()
  await expect(profile).toHaveAttribute('aria-expanded', 'false')
  await expect(profile).toBeFocused()
})

test('Escape cancels a pending hover over Help when leaving Theme', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Profile' }).click()
  const theme = page.getByRole('button', { name: 'Theme System' })
  const help = page.getByRole('button', { name: 'Help' })
  await theme.press('ArrowRight')
  await expect(theme).toHaveAttribute('aria-expanded', 'true')
  const start = new Date()
  await page.clock.install({ time: start })
  await page.clock.pauseAt(new Date(start.getTime() + 1000))
  await help.hover()
  await page.keyboard.press('Escape')
  await expect(theme).toBeFocused()
  await page.clock.runFor(500)
  await expect(help).toHaveAttribute('aria-expanded', 'false')
  await expect(theme).toBeFocused()
})

test('hover switches submenus and keeps Help open across the gap', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Profile' }).click()
  const theme = page.getByRole('button', { name: 'Theme System' })
  const help = page.getByRole('button', { name: 'Help' })
  await theme.hover()
  await expect(theme).toHaveAttribute('aria-expanded', 'true')
  await help.hover()
  const github = page.getByRole('menuitem', { name: 'GitHub' })
  await github.hover()
  await expect(theme).toHaveAttribute('aria-expanded', 'false')
  await expect(help).toHaveAttribute('aria-expanded', 'true')
  await theme.hover()
  await expect(github).toBeHidden()
  await expect(theme).toHaveAttribute('aria-expanded', 'true')
})

async function expectTouchTarget(target: Locator) {
  await expect(target).toBeVisible()
  const box = await target.boundingBox()
  if (!box) throw new Error('Missing touch target')
  expect(Math.round(Math.min(box.width, box.height))).toBeGreaterThanOrEqual(44)
}

test.describe('phone', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true })
  test('Close explains itself on focus and hover while a tap closes the sheet immediately', async ({
    page,
  }) => {
    await page.goto('/')
    const profile = page.getByRole('button', { name: 'Profile' })
    const close = page.getByRole('button', { name: 'Close', exact: true })
    const tooltip = page.getByRole('tooltip')
    await profile.tap()
    await expectTouchTarget(close)
    await expect(tooltip).toHaveCount(0)
    await close.tap()
    await expect(profile).toBeFocused()

    await profile.press('Enter')
    await page.getByRole('link', { name: 'Account' }).press('Shift+Tab')
    await expect(close).toBeFocused()
    await expect(tooltip).toHaveText('Close')
    await page.keyboard.press('Escape')
    await expect(profile).toBeFocused()

    await profile.tap()
    await expect(page.getByRole('link', { name: 'Account' })).toBeFocused()
    await expect(tooltip).toHaveCount(0)
    await close.hover()
    await expect(tooltip).toHaveText('Close')
    await page.keyboard.press('Escape')
    await expect(profile).toBeFocused()
  })

  test('Help replaces the profile sheet content, shows the server version and returns to Help', async ({
    page,
  }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Profile' }).tap()
    const help = page.getByRole('button', { name: 'Help' })
    await expectTouchTarget(help)
    await help.tap()
    await expectTouchTarget(page.getByRole('menuitem').first())
    await expect(help).toBeHidden()
    await expect(page.getByText('duoRabbit dev')).toBeVisible()
    await expect(page.getByRole('menuitem', { name: 'Release notes' })).toBeFocused()
    await page.keyboard.press('ArrowUp')
    await expect(page.getByRole('menuitem', { name: 'Report a bug' })).toBeFocused()
    const back = page.getByRole('button', { name: 'Back' })
    await back.press('Tab')
    await expect(page.getByRole('menuitem', { name: 'Release notes' })).toBeFocused()
    await back.tap()
    await expect(help).toBeFocused()
  })
})

test('a refused public version request leaves Help and the session available', async ({ page }) => {
  await page.route('/api/version', (route) =>
    route.fulfill({ status: 401, json: { code: 'unauthenticated' } }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Profile' }).click()
  const help = page.getByRole('button', { name: 'Help' })
  const response = page.waitForResponse('/api/version')
  await help.click()
  expect((await response).status()).toBe(401)
  await expect(page.getByRole('menuitem', { name: 'Release notes' })).toBeFocused()
  await expect(page.getByRole('menuitem')).toHaveCount(4)
  await expect(page.getByText(/^duoRabbit /)).toBeHidden()
  await page.keyboard.press('Escape')
  await expect(help).toBeFocused()
})

test('the desktop profile and both submenus fit a short window without scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 320 })
  await page.goto('/')
  await page.getByRole('button', { name: 'Profile' }).click()
  const profile = page.getByRole('dialog', { name: 'Profile' })
  await expect(profile.getByRole('button', { name: 'Log out' })).toBeInViewport({ ratio: 1 })
  await profile.getByRole('button', { name: 'Theme System' }).click()
  await expect(page.getByRole('menuitemradio', { name: 'Warm' })).toBeInViewport({ ratio: 1 })
  await profile.getByRole('button', { name: 'Help' }).click()
  await expect(page.getByText('duoRabbit dev')).toBeInViewport({ ratio: 1 })
})
