import { setHidden } from './visibility'
import { type Page, expect, test } from '@playwright/test'

test.beforeEach(async ({ context }) => {
  await context.route('/api/**', (route) => {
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

test('one Back from Settings restores the address, draft, scroll and profile focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 400 })
  await page.goto('/projects/new?source=test#draft')
  const name = page.getByLabel('Project name')
  await name.fill('Unpublished')
  await page.evaluate(() => {
    window.scrollTo(0, 120)
  })
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Account' }).click()
  await expect(page).toHaveURL(/\/settings\/account$/)
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('heading', { name: 'Personal information' })).toBeVisible()
  await expect(dialog.getByText('owner@example.org')).toBeVisible()
  await page.getByRole('link', { name: 'Appearance' }).click()
  await page.getByRole('link', { name: 'Account' }).click()
  await page.goBack()
  await expect(page).toHaveURL('/projects/new?source=test#draft')
  await expect(page.getByRole('button', { name: 'Profile' })).toBeFocused()
  await expect(name).toHaveValue('Unpublished')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120)
})

async function fillPasswords(page: Page, repeat = 'new secret') {
  await page.getByLabel('Current password', { exact: true }).fill('old secret')
  await page.getByLabel('New password', { exact: true }).fill('new secret')
  await page.getByLabel('Repeat new password').fill(repeat)
  return page.getByRole('button', { name: 'Change password' })
}

test('mismatched passwords stay in the form without a request', async ({ page }) => {
  let writes = 0
  await page.route('/api/password', (route) => {
    writes++
    return route.abort()
  })
  await page.goto('/settings/account')
  await expect(page.getByText(/other sessions.*unsaved drafts/i)).toBeVisible()
  const submit = await fillPasswords(page, 'different')
  await submit.click()
  await expect(page.getByLabel('Repeat new password')).toHaveAccessibleDescription(
    'Passwords do not match.',
  )
  await expect(page.getByLabel('Repeat new password')).toBeFocused()
  expect(writes).toBe(0)
})

test('one password change clears fields and drafts across tabs', async ({ page, context }) => {
  const peer = await context.newPage()
  await peer.goto('/projects/new')
  const draft = peer.getByLabel('Project name')
  await draft.fill('Private')
  await page.goto('/settings/account')
  const requests: unknown[] = []
  const gate = Promise.withResolvers<undefined>()
  await page.route('/api/password', async (route) => {
    requests.push([route.request().method(), route.request().postDataJSON()])
    await gate.promise
    await route.fulfill({ status: 204 })
  })
  const submit = await fillPasswords(page)
  await submit.dblclick()
  await expect(submit).toHaveAttribute('aria-busy', 'true')
  await page.getByLabel('Repeat new password').press('Enter')
  await expect(submit).toBeDisabled()
  await page.getByRole('link', { name: 'Appearance' }).click()
  await expect(submit).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(page).toHaveURL('/settings/account')
  await page.goBack()
  await expect(page).toHaveURL('/settings/account')
  await expect(submit).toBeDisabled()
  gate.resolve(undefined)
  await expect(page.getByText('Password changed.')).toBeVisible()
  await expect(page).toHaveURL(/\/settings\/account$/)
  for (const label of ['Current password', 'New password', 'Repeat new password'])
    await expect(page.getByLabel(label, { exact: true })).toHaveValue('')
  await expect(draft).toHaveValue('')
  await page.getByLabel('Current password').fill('another secret')
  await expect(page.getByText('Password changed.')).toHaveCount(0)
  expect(requests).toEqual([
    ['POST', { current_password: 'old secret', new_password: 'new secret' }],
  ])
})

test('password refusals preserve access until the server reports an expired session', async ({
  page,
}) => {
  await page.goto('/settings/account')
  const submit = await fillPasswords(page)
  for (const [status, code, message] of [
    [400, 'invalid_password', 'Use 8–128 printable ASCII characters, including spaces.'],
    [400, 'same_password', 'Choose a different password.'],
    [400, 'weak_password', 'Choose a stronger password.'],
    [403, 'wrong_password', 'Incorrect current password.'],
    [429, 'too_many_attempts', 'Too many attempts. Try again later.'],
  ] as const) {
    await page.route('/api/password', (route) => route.fulfill({ status, json: { code } }), {
      times: 1,
    })
    await submit.click()
    await expect(page.getByRole('alert')).toHaveText(message)
    if (status === 429) continue
    const field = page.getByLabel(code === 'wrong_password' ? 'Current password' : 'New password', {
      exact: true,
    })
    await expect(field).toHaveAccessibleDescription(message)
    await expect(field).toBeFocused()
    await expect(page.getByLabel('Repeat new password')).toHaveValue('new secret')
  }
  await page.route('/api/password', (route) =>
    route.fulfill({ status: 401, json: { code: 'unauthenticated' } }),
  )
  await submit.click()
  await expect(page).toHaveURL(/\/login$/)
})

test('losing the response leaves the result unknown and never replays the change', async ({
  page,
}) => {
  let attempts = 0
  await page.route('/api/password', (route) => {
    attempts++
    return route.abort()
  })
  await page.goto('/settings/account')
  const submit = await fillPasswords(page)
  let checks = 0
  await page.route('/api/me', (route) => {
    checks++
    return route.fallback()
  })
  await submit.click()
  await expect(page.getByRole('alert')).toContainText(
    'We could not confirm whether your password changed.',
  )
  await expect(page.getByRole('alert')).toContainText('Try signing in with your new password.')
  await expect(page.getByRole('alert')).toBeFocused()
  await page.context().setOffline(true)
  await page.context().setOffline(false)
  await expect(submit).toBeEnabled()
  expect(attempts).toBe(1)
  expect(checks).toBe(0)
})

test('Settings keeps navigation and dismissal visible while the form scrolls', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/settings/account')
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  const close = dialog.getByRole('button', { name: 'Close' })
  const account = dialog.getByRole('link', { name: 'Account' })
  const appearance = dialog.getByRole('link', { name: 'Appearance' })
  for (const width of [320, 767, 768, 1280]) {
    await page.setViewportSize({ width, height: 400 })
    await expect(account).toHaveAttribute('aria-current', 'page')
    const box = await dialog.boundingBox()
    if (width < 768) {
      expect(box).toEqual({ x: 0, y: 0, width, height: 400 })
      expect((await account.boundingBox())?.y).toBe((await appearance.boundingBox())?.y)
    } else {
      expect(box?.height).toBeLessThanOrEqual(340)
      expect(box?.width).toBeLessThanOrEqual(Math.min(820, width - 32))
    }
    const before = await close.boundingBox()
    await dialog.getByLabel('Repeat new password').focus()
    await expect(dialog.getByLabel('Repeat new password')).toBeInViewport()
    await expect(account).toBeInViewport()
    expect(await close.boundingBox()).toEqual(before)
    await appearance.click()
    await expect(appearance).toHaveAttribute('aria-current', 'page')
    expect(await dialog.boundingBox()).toEqual(box)
    await account.click()
  }
})

for (const width of [320, 768]) {
  test(`the focused password and validation stay above the keyboard at ${String(width)}px`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width, height: 640 })
    await page.goto('/settings/account')
    const submit = await fillPasswords(page, 'different')
    const repeat = page.getByLabel('Repeat new password')
    await page.evaluate(() => {
      const viewport = window.visualViewport
      if (!viewport) throw new Error('Missing visual viewport')
      Object.defineProperty(viewport, 'height', { value: 260 })
      Object.defineProperty(viewport, 'offsetTop', { value: 40 })
      viewport.dispatchEvent(new Event('resize'))
    })
    const dialog = page.getByRole('dialog', { name: 'Settings' })
    await expect
      .poll(async () => dialog.boundingBox())
      .toMatchObject(width === 320 ? { y: 40, height: 260 } : { y: 59.5, height: 221 })
    await expect
      .poll(async () => repeat.evaluate((el) => el.getBoundingClientRect().bottom))
      .toBeLessThanOrEqual(300)
    await submit.click()
    const alert = page.getByRole('alert')
    await expect(alert).toHaveText('Passwords do not match.')
    await expect
      .poll(async () => alert.evaluate((el) => el.getBoundingClientRect().bottom))
      .toBeLessThanOrEqual(300)
  })
}

test('Settings traps focus and dismisses with Escape or the backdrop', async ({ page }) => {
  await page.goto('/projects/new')
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.click()
  await page.getByRole('link', { name: 'Account' }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  const close = dialog.getByRole('button', { name: 'Close' })
  await expect(dialog).toHaveCSS('animation-duration', '0.18s')
  await expect(close).toBeFocused()
  await page.keyboard.press('Shift+Tab')
  await expect(dialog.getByRole('button', { name: 'Change password' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(close).toBeFocused()
  await fillPasswords(page)
  await dialog.getByRole('link', { name: 'Appearance' }).click()
  await dialog.getByRole('link', { name: 'Account' }).click()
  await expect(dialog.getByLabel('Repeat new password')).toHaveValue('')
  await page.keyboard.press('Escape')
  await expect(profile).toBeFocused()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await profile.click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await expect(dialog).toHaveCSS('animation-duration', '0s')
  await page.mouse.click(10, 10)
  await expect(profile).toBeFocused()
})

test('access checks mask both the dialog and the draft until the session is confirmed', async ({
  page,
}) => {
  await page.goto('/projects/new')
  const name = page.getByLabel('Project name')
  await name.fill('Private')
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Account' }).click()
  await fillPasswords(page)
  const gate = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await gate.promise
    await route.fulfill({ json: { email: 'owner@example.org' } })
  })
  await setHidden(page, true)
  await setHidden(page, false)
  await expect(page.getByRole('status')).toHaveText('Loading…')
  await expect(name).toBeHidden()
  await expect(page.getByLabel('Repeat new password')).toBeHidden()
  expect(await page.getByRole('dialog').count()).toBe(0)
  expect(await page.getByRole('tooltip').count()).toBe(0)
  expect(await page.locator('body').ariaSnapshot()).not.toMatch(
    /owner@example.org|Private|Current password|Profile/,
  )
  await page.keyboard.press('Tab')
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  gate.resolve(undefined)
  await expect(page.getByLabel('Repeat new password')).toHaveValue('new secret')
  await page.keyboard.press('Escape')
  await expect(name).toHaveValue('Private')
})

test('an offline password change keeps the draft without suggesting a write took place', async ({
  page,
  context,
}) => {
  await page.goto('/settings/account')
  const submit = await fillPasswords(page)
  await context.setOffline(true)
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('You’re offline.')
  await expect(submit).toHaveAttribute('aria-busy', 'false')
  await context.setOffline(false)
  await expect(page.getByLabel('New password', { exact: true })).toHaveValue('new secret')
})

test('Back after a password change returns to an empty project form', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 })
  await page.route('/api/password', (route) => route.fulfill({ status: 204 }))
  await page.goto('/projects/new')
  const draft = page.getByLabel('Project name')
  await draft.fill('Private draft')
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Account' }).click()
  const submit = await fillPasswords(page)
  await submit.press('Enter')
  await expect(page.getByText('Password changed.')).toBeInViewport()
  await page.goBack()
  await expect(page).toHaveURL('/projects/new')
  await expect(draft).toHaveValue('')
})

test('signing out in another tab supersedes a pending password change even after sign-in', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await other.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await other.goto('/')
  await other.getByRole('button', { name: 'Profile' }).click()
  await other.getByRole('button', { name: 'Log out' }).click()

  const gate = Promise.withResolvers<undefined>()
  const settled = Promise.withResolvers<undefined>()
  await page.route('/api/password', async (route) => {
    await gate.promise
    await route.fulfill({ status: 204 })
    settled.resolve(undefined)
  })
  await page.goto('/projects/new')
  const draft = page.getByLabel('Project name')
  await draft.fill('Private draft')
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.click()
  await page.getByRole('link', { name: 'Account' }).click()
  const submit = await fillPasswords(page)
  const sent = page.waitForRequest('**/api/password')
  await submit.click()
  await sent
  await other.getByRole('button', { name: 'Log out' }).click()
  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(draft).toHaveCount(0)
  await expect(page.getByLabel('Repeat new password')).toHaveCount(0)

  const email = 'owner@example.org'
  await page.route('/api/login', (route) => route.fulfill({ json: { email } }))
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill('example password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(draft).toHaveValue('')
  await draft.fill('New draft')
  gate.resolve(undefined)
  await settled.promise
  await expect(page).toHaveURL('/projects/new')
  await profile.click()
  await page.getByRole('link', { name: 'Account' }).click()
  await expect(page.getByLabel('Repeat new password')).toHaveValue('')
  await expect(page.getByText('Password changed.')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(draft).toHaveValue('New draft')
})

test('Account keeps the full email and the password action in reach', async ({ page }) => {
  const email = 'owner' + 'x'.repeat(56) + '@example.org'
  await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.setViewportSize({ width: 768, height: 640 })
  await page.goto('/settings/account')
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  const submit = dialog.getByRole('button', { name: 'Change password' })
  await expect(submit).toBeInViewport({ ratio: 1 })
  for (const width of [768, 320]) {
    await page.setViewportSize({ width, height: 640 })
    await expect(dialog.getByText(email)).toBeInViewport({ ratio: 1 })
    await expect(dialog.getByRole('heading', { name: 'Security' })).toBeInViewport()
    await submit.focus()
    await expect(submit).toBeInViewport({ ratio: 1 })
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport()
  }
})
