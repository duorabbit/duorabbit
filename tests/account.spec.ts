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

test('Account shows the owner and returns from Personal to the same draft', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 })
  await page.goto('/projects/new')
  const name = page.getByLabel('Project name')
  await name.fill('Unpublished')
  await page.evaluate(() => {
    window.scrollTo(0, 120)
  })
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Account' }).click()
  await expect(page).toHaveURL(/\/settings\/account$/)
  await expect(page.getByRole('heading', { name: 'Personal information' })).toBeVisible()
  await expect(page.getByText('owner@example.org')).toBeVisible()
  await page.getByRole('link', { name: 'Appearance' }).click()
  await page.getByRole('link', { name: 'Account' }).click()
  await page.getByRole('link', { name: 'Back to app' }).click()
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
  await expect(submit).toBeDisabled()
  gate.resolve(undefined)
  await expect(page.getByText('Password changed.')).toBeVisible()
  await expect(page).toHaveURL(/\/settings\/account$/)
  for (const label of ['Current password', 'New password', 'Repeat new password'])
    await expect(page.getByLabel(label, { exact: true })).toHaveValue('')
  await expect(draft).toHaveValue('')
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
  await submit.click()
  await expect(page.getByRole('alert')).toContainText(
    'We could not confirm whether your password changed.',
  )
  await page.context().setOffline(true)
  await page.context().setOffline(false)
  await expect(submit).toBeEnabled()
  expect(attempts).toBe(1)
})
