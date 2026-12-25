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
    for (const [label, role, message] of [
      ['Error', 'alert', 'Preview failed'],
      ['Warning', 'alert', 'Unsaved preview'],
      ['Info', 'status', 'Preview ready'],
      ['Success', 'status', 'Preview saved'],
    ]) {
      await page.getByLabel('Notification type').selectOption({ label })
      await button('Show notification').press('Enter')
      await expect(page.getByRole(role).filter({ hasText: message })).toBeVisible()
      await button('Close').press('Enter')
      await expect(button('Show notification')).toBeFocused()
    }
    await button('Replay motion').press('Enter')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  }
  expect(requests).toEqual([])
})

test('the catalog shows focus, hover and press feedback on the same action', async ({ page }) => {
  await page.goto('/dev/ui')
  const action = page.getByRole('button', { name: 'Show notification' })
  await expect(action).toBeVisible()
  await action.focus()
  await expect(action).toHaveCSS('outline-style', 'solid')
  const raised = await action.evaluate((el) => getComputedStyle(el).boxShadow)
  expect(raised).not.toBe('none')
  const background = await action.evaluate((el) => getComputedStyle(el).backgroundColor)
  await action.hover()
  await expect(action).not.toHaveCSS('background-color', background)
  await expect(action).toHaveCSS('background-image', /linear-gradient/)
  await page.mouse.down()
  await expect(action).toHaveCSS('background-image', 'none')
  await expect(action).not.toHaveCSS('box-shadow', raised)
  await page.mouse.up()
  await expect(action).toHaveCSS('background-image', /linear-gradient/)
  await expect(action).toHaveCSS('box-shadow', raised)
})

for (const mode of ['ordinary', 'system reduced', 'app reduced']) {
  test('notification entrance and dismissal with ' + mode + ' motion', async ({ page }) => {
    await page.emulateMedia({
      reducedMotion: mode === 'system reduced' ? 'reduce' : 'no-preference',
    })
    await page.route('/api/**', (route) => route.abort())
    if (mode === 'app reduced') {
      await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
      await page.route('/api/me', (route) =>
        route.fulfill({ json: { email: 'owner@example.org' } }),
      )
      await page.goto('/settings/appearance')
      const on = page.getByRole('radio', { name: 'On', exact: true })
      await on.press('Space')
      await expect(on).toBeChecked()
    }
    await page.goto('/dev/ui')
    const show = page.getByRole('button', { name: 'Show notification' })
    const close = page.getByRole('button', { name: 'Close', exact: true })
    const message = page.getByText('Preview saved')
    // Observe whole animations even when a frame finishes before the next assertion.
    const animations = await page.evaluateHandle(() => {
      const events = []
      document.addEventListener('animationstart', (event) => {
        if (event.target.textContent.includes('Preview saved')) events.push(event.animationName)
      })
      return events
    })
    await show.press('Enter')
    await expect(message).toBeVisible()
    const count = mode === 'ordinary' ? 1 : 0
    await expect.poll(() => animations.jsonValue()).toHaveLength(count)
    await close.press('Enter')
    await expect(show).toBeFocused()
    await expect(close).toHaveCount(0)
    await expect(message).toHaveCount(0)
    expect(await animations.jsonValue()).toHaveLength(count * 2)
  })
}
