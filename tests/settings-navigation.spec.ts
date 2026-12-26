import { setHidden } from './visibility'
import { expect, test } from '@playwright/test'
import { mockTrackingHistory } from './tracking-history'

const project = {
  id: 'z3v5x2mq7tbz',
  name: 'Orchard',
  description: 'Trees',
  time_zone: 'Europe/Kyiv',
  allowed_domains: ['example.org'],
  has_picture: false,
}
test.beforeEach(async ({ context }) => {
  await context.route('/api/**', (route) => {
    const data: Record<string, unknown> = {
      '/api/setup': { needed: false },
      '/api/me': { email: 'owner@example.org' },
      '/api/projects': [project],
      ['/api/projects/' + project.id]: project,
    }
    const json = data[new URL(route.request().url()).pathname]
    if (route.request().method() !== 'GET' || !json) throw new Error('Unexpected API request')
    return route.fulfill({ json })
  })
  await mockTrackingHistory({ context })
})

test('settings keep the editor still while changing appearance and return to its draft', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 360 })
  const path = '/projects/' + project.id + '/settings?source=all#draft'
  await page.goto(path)
  const name = page.getByLabel('Project name')
  await expect(name).toHaveValue('Orchard')
  await name.fill('Unpublished')
  await page.evaluate(() => {
    window.scrollTo(0, 100)
  })
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.click()
  expect(await page.evaluate(() => window.scrollY)).toBe(100)
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await dialog.getByRole('radio', { name: 'Paper' }).click()
  await dialog.getByRole('link', { name: 'Account' }).click()
  await expect(dialog.getByRole('heading', { name: 'Account' })).toBeVisible()
  expect(await page.evaluate(() => window.scrollY)).toBe(100)
  await page.mouse.click(10, 10)
  await expect(page).toHaveURL(path)
  await expect(profile).toBeFocused()
  await expect(name).toHaveValue('Unpublished')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(100)
})

test('session verification restores the dialog over the same part of the new project', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 400 })
  const path = '/projects/new?from=all#draft'
  await page.goto(path)
  const name = page.getByLabel('Project name')
  await name.fill('Private')
  await page.evaluate(() => {
    window.scrollTo(0, 100)
  })
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await dialog.getByRole('radio', { name: 'Snow' }).click()
  await dialog.getByRole('link', { name: 'Account' }).click()
  const field = dialog.getByLabel('Current password', { exact: true })
  await field.fill('secret')
  expect(await page.evaluate(() => window.scrollY)).toBe(100)
  const gate = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await gate.promise
    await route.fulfill({ json: { email: 'owner@example.org' } })
  })
  await setHidden(page, true)
  await setHidden(page, false)
  await expect(page.getByRole('status')).toHaveText('Loading…')
  await expect(dialog).toBeHidden()
  await expect(name).toBeHidden()
  gate.resolve(undefined)
  await expect(field).toHaveValue('secret')
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(100)
  await page.goBack()
  await expect(page).toHaveURL(path)
  await expect(name).toHaveValue('Private')
  await expect(profile).toBeFocused()
})

test('a bookmark returns through sign-in and one Back still closes it after reload', async ({
  page,
}) => {
  await page.route(
    '/api/me',
    (route) => route.fulfill({ status: 401, json: { code: 'unauthenticated' } }),
    { times: 1 },
  )
  await page.route('/api/login', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await page.goto('/settings')
  await page.getByLabel('Email').fill('owner@example.org')
  await page.getByLabel('Password', { exact: true }).fill('password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL('/settings/appearance')
  const dialog = page.getByRole('dialog', { name: 'Settings' })
  await dialog.getByRole('link', { name: 'Account' }).click()
  await expect(page).toHaveURL('/settings/account')
  await page.reload()
  await expect(dialog.getByRole('heading', { name: 'Account' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL('/projects/' + project.id + '/settings')
  await expect(page.getByLabel('Project name')).toHaveValue('Orchard')
})

test('Escape dismisses the font list before leaving settings', async ({ page }) => {
  await page.goto('/projects/new?from=all#draft')
  const name = page.getByLabel('Project name')
  await name.fill('My draft')
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  const font = page.getByRole('combobox', { name: 'Interface font' })
  await font.click()
  await expect.poll(() => font.evaluate((el) => el.matches(':open'))).toBe(true)
  await page.keyboard.press('Escape')
  await expect(font).toBeFocused()
  await expect.poll(() => font.evaluate((el) => el.matches(':open'))).toBe(false)
  await page.keyboard.press('Escape')
  await expect(profile).toBeFocused()
  await expect(page).toHaveURL('/projects/new?from=all#draft')
  await expect(name).toHaveValue('My draft')
})

test.describe('touch navigation', () => {
  test.use({ hasTouch: true })
  test('the close button and both sections stay reachable with enlarged labels', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.setViewportSize({ width: 320, height: 400 })
    const path = '/projects/' + project.id + '/settings?source=mobile#draft'
    await page.goto(path)
    const name = page.getByLabel('Project name')
    await expect(name).toHaveValue('Orchard')
    await name.fill('Pear')
    const profile = page.getByRole('button', { name: 'Profile' })
    await profile.tap()
    await page.getByRole('link', { name: 'Account' }).tap()
    const dialog = page.getByRole('dialog', { name: 'Settings' })
    await expect(dialog).toBeVisible()
    await page.addStyleTag({ content: 'body {font-size: 22px; line-height: 1.4}' })
    const close = dialog.getByRole('button', { name: 'Close', exact: true })
    const account = dialog.getByRole('link', { name: 'Account' })
    const appearance = dialog.getByRole('link', { name: 'Appearance' })
    for (const width of [320, 767, 768]) {
      await page.setViewportSize({ width, height: width === 768 ? 200 : 400 })
      for (const control of [close, account, appearance]) {
        await expect(control).toBeInViewport({ ratio: 1 })
        const box = await control.boundingBox()
        expect(box?.height).toBeGreaterThanOrEqual(44)
        expect(box?.width).toBeGreaterThanOrEqual(44)
      }
    }
    await appearance.tap()
    await dialog.getByRole('radio', { name: 'Paper' }).tap()
    await account.tap()
    await close.tap()
    await expect(page).toHaveURL(path)
    await expect(name).toHaveValue('Pear')
    await expect(profile).toBeFocused()
  })
})

test.describe('phone settings', () => {
  test.use({ hasTouch: true })
  for (const width of [320, 390]) {
    test(`Close explains itself only on deliberate focus or hover at ${String(width)}px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 640 })
      await page.goto('/projects/new')
      const profile = page.getByRole('button', { name: 'Profile' })
      const dialog = page.getByRole('dialog', { name: 'Settings' })
      const close = dialog.getByRole('button', { name: 'Close', exact: true })
      const tooltip = page.getByRole('tooltip')
      for (const section of ['Account', 'Appearance']) {
        await profile.tap()
        await page
          .getByRole('link', { name: section === 'Account' ? 'Account' : 'Settings', exact: true })
          .tap()
        await expect(dialog.getByRole('heading', { name: section, exact: true })).toBeVisible()
        await expect(close).toBeFocused()
        await dialog.evaluate(async (el) => {
          await Promise.all(el.getAnimations().map((a) => a.finished))
        })
        await expect(page.getByText('Close', { exact: true })).toHaveCount(0)
        if (section === 'Account') {
          await page.keyboard.press('Tab')
          await expect(dialog.getByRole('link', { name: 'Account' })).toBeFocused()
          await page.keyboard.press('Shift+Tab')
          await expect(close).toBeFocused()
        } else {
          await close.hover()
        }
        await expect(tooltip).toHaveText('Close')
        await page.keyboard.press('Escape')
        await expect(profile).toBeFocused()
      }
    })
  }
})
