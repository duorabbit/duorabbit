import { expect, test } from '@playwright/test'

test('the catalog works offline from the dashboard API at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 })
  const requests = []
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    (route) => {
      requests.push(route.request().method())
      return route.abort()
    },
  )
  await page.goto('/dev/ui')
  await expect(page.getByRole('heading', { name: 'UI catalog' })).toBeVisible()
  const button = (name) => page.getByRole('button', { name, exact: true })
  for (const theme of ['Dark', 'Light']) {
    await button('Theme').press('Enter')
    await page.keyboard.press(theme === 'Dark' ? 'End' : 'Home')
    if (theme === 'Light') await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    await expect(page.locator('html')).toHaveCSS('color-scheme', theme.toLowerCase())
    await button('Profile').press('Enter')
    await expect(page.getByRole('dialog', { name: 'Profile' })).toContainText('mira@example.test')
    await page.keyboard.press('Escape')
    await expect(button('Profile')).toBeFocused()
    await button('Show notification').press('Enter')
    await expect(page.getByRole('status')).toContainText('Preview saved')
    await button('Close').press('Enter')
    await button('Replay motion').press('Enter')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  }
  expect(requests).toEqual([])
})
