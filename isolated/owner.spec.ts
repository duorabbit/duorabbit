import { expect } from '@playwright/test'
import { test } from './server'

test('the owner can postpone a project and return to it after signing in', async ({
  page,
  baseURL,
}) => {
  expect(baseURL).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  const errors: string[] = []
  await page.context().route('**/*', (route) => {
    const url = route.request().url()
    if (new URL(url).origin === baseURL) return route.continue()
    errors.push(url)
    return route.abort()
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    // Chromium reports the expected 401 when revisiting a protected page after logout.
    if (baseURL && message.location().url === baseURL + '/api/me' && message.text().includes('401'))
      return
    errors.push(message.text())
  })
  const email = 'owner@example.org'
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const signIn = async (action: string) => {
    await page.getByLabel('Email').fill(email)
    const password = page.getByLabel('Password', { exact: true })
    await page.keyboard.press('Tab')
    await expect(password).toBeFocused()
    await password.fill('vivid birch spindle lunar otter')
    await expect(button(action)).toBeEnabled()
    await password.press('Enter')
    if (action === 'Create account') {
      await expect(page).toHaveURL(/\/projects\/new$/)
    } else {
      await expect(button('Profile')).toBeVisible()
      await expect(button('Profile')).toHaveAttribute('title', email)
    }
  }
  const empty = page.getByText('No projects yet')
  const login = page.getByRole('heading', { name: 'Welcome back' })
  const first = page.getByRole('group', { name: 'First setup' })
  await page.goto('/')
  await signIn('Create account')
  await expect(first).toContainText('Completed')
  await button('Skip for now').click()
  await expect(page).toHaveURL(/\/projects$/)
  await expect(first).toHaveCount(0)
  await expect(empty).toBeVisible()
  await button('Profile').click()
  await button('Log out').click()
  await button('Log out').click()
  await expect(login).toBeVisible()
  await signIn('Sign in')
  await expect(empty).toBeVisible()
  await expect(first).toHaveCount(0)

  const name = page.getByLabel('Project name')
  await button('New project').click()
  await name.fill('Discarded')
  await button('Cancel').click()
  await button('Discard').click()
  await expect(empty).toBeVisible()
  await button('New project').click()
  await expect(name).toHaveValue('')
  await name.fill('Orchard')
  await page.getByLabel('Restrict to specific domains').check()
  await page.getByLabel('Add domains').fill('EXAMPLE.ORG')
  await button('Create project').click()
  await expect(page).toHaveURL(/\/projects\/[a-z2-7]{12}\/settings$/)
  await expect(page.getByText('Project created')).toBeVisible()
  await button('Skip for now').click()
  await expect(button('Remove example.org')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(/\/projects$/)
  const projects = page.getByRole('listitem')
  await expect(projects).toHaveCount(1)
  await expect(projects).toContainText('Orchard')
  // Use a distinct URL so Back returns to a protected history entry after sign-out.
  await page.goto('/projects?view=list')
  await expect(projects).toContainText('Orchard')
  await button('Profile').click()
  await button('Log out').click()
  await button('Log out').click()
  await expect(login).toBeVisible()
  await page.goBack()
  await expect(login).toBeVisible()
  await expect(page.getByText(email).or(page.getByTitle(email))).toHaveCount(0)
  await expect(page.getByText('Orchard')).toHaveCount(0)
  await signIn('Sign in')
  // Back restored an explicit list bookmark, which takes precedence over automatic selection.
  await expect(page).toHaveURL('/projects')
  await expect(projects).toHaveCount(1)
  await expect(projects).toContainText('Orchard')
  await button('Profile').click()
  await button('Log out').click()
  await button('Log out').click()
  await expect(login).toBeVisible()
  await signIn('Sign in')
  await expect(page).toHaveURL(/\/projects\/[a-z2-7]{12}\/settings$/)
  await expect(page.getByRole('heading', { name: 'Orchard' })).toBeVisible()
  await name.fill('  Apple orchard  ')
  await page.getByLabel('Description').fill('  Green\nTrees  ')
  await page.getByLabel('Time zone', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Find a time zone' }).fill('Tokyo')
  await page.getByRole('option', { name: /Asia\/Tokyo/ }).click()
  await page.getByLabel('Add domains').fill('https://BÜCHER.de/store')
  await button('Save changes').click()
  await expect(page.getByRole('heading', { name: 'Apple orchard' })).toBeVisible()
  await page.reload()
  await expect(name).toHaveValue('Apple orchard')
  await expect(page.getByLabel('Description')).toHaveValue('Green\nTrees')
  await expect(page.getByLabel('Time zone', { exact: true })).toContainText('Asia/Tokyo')
  await expect(page.getByRole('button', { name: 'Remove xn--bcher-kva.de' })).toBeVisible()
  const upload = page.waitForRequest(
    (request) => request.method() === 'PUT' && request.url().endsWith('/picture'),
  )
  await page.locator('input[type=file]').setInputFiles({
    name: 'orchard.png',
    mimeType: 'image/png',
    buffer: await page.screenshot(),
  })
  await button('Save picture').click()
  const put = await upload
  await expect(button('Remove picture')).toBeVisible()
  const picture = await page.request.get(put.url())
  expect(picture.status()).toBe(200)
  expect(picture.headers()['content-type']).toBe(put.headers()['content-type'])
  const bytes = put.postDataBuffer()
  if (!bytes) throw new Error('Missing picture body')
  expect((await picture.body()).equals(bytes)).toBe(true)
  const settings = page.url()
  await button('Delete project').click()
  await button('Move to Trash').click()
  await expect(page).toHaveURL('/projects')
  await page.goto('/projects/trash')
  await expect(projects).toContainText('Apple orchard')
  await expect(projects.locator('img')).toHaveJSProperty('naturalWidth', 512)
  await button('Restore').click()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  await page.goto(settings)
  await expect(name).toHaveValue('Apple orchard')
  await expect(page.getByLabel('Time zone', { exact: true })).toContainText('Asia/Tokyo')
  await button('Delete project').click()
  await button('Move to Trash').click()
  await expect(page).toHaveURL('/projects')
  await page.goto('/projects/trash')
  await button('Delete permanently').click()
  const confirmation = page.getByRole('dialog')
  await expect(confirmation.locator('img')).toHaveJSProperty('naturalWidth', 512)
  await confirmation.getByRole('textbox').fill('Apple orchard')
  await confirmation.getByRole('button', { name: 'Delete permanently' }).click()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  const missing = await page.request.get(put.url().replace(/\/picture$/, ''))
  expect(missing.status()).toBe(404)
  expect(await missing.json()).toEqual({ code: 'project_not_found' })
  await page.reload()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  expect(errors).toEqual([])
})

test('the owner can create a first project without leaving setup', async ({ page }) => {
  await page.goto('/setup')
  await page.getByLabel('Email').fill('owner@example.org')
  await page.getByLabel('Password', { exact: true }).fill('vivid birch spindle lunar otter')
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('group', { name: 'First setup' })).toContainText('Completed')
  await expect(page.getByLabel('Project name')).toBeVisible()
  await expect(page.getByLabel('Description')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: /^(General|Tracking)$/ })).toHaveCount(0)
  await page.getByLabel('Project name').fill('Orchard')
  await expect(page.getByLabel('Allow all domains')).toBeChecked()
  await expect(page.getByRole('textbox', { name: 'Add domains' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page).toHaveURL(/\/projects\/[a-z2-7]{12}\/settings$/)
  await expect(page.getByText('Project created')).toBeVisible()
  await expect(page.getByRole('group', { name: 'First setup' })).toContainText(
    /Account.*Project.*Installation/,
  )
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await expect(page.locator('pre')).toContainText(
    new URL(page.url()).pathname.split('/')[2] ?? 'missing project ID',
  )
  await page.reload()
  await expect(page.getByRole('group', { name: 'First setup' })).toHaveCount(0)
  await expect(page.getByLabel('Allow all domains')).toBeChecked()
  await expect(page.getByLabel('Description')).toHaveValue('')
  await expect(page.getByLabel('Project name')).toHaveValue('Orchard')
})

test('changing the password replaces this session and ends the other browser session', async ({
  page,
  browser,
  baseURL,
}) => {
  const email = 'owner@example.org'
  const old = 'vivid birch spindle lunar otter'
  const fresh = 'distant olive prism winter anchor'
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(old)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page).toHaveURL(/\/projects\/new$/)
  const other = await browser.newContext({ baseURL })
  try {
    const second = await other.newPage()
    await second.goto('/settings/account')
    const login = async (password: string) => {
      await second.getByLabel('Email').fill(email)
      await second.getByLabel('Password', { exact: true }).fill(password)
      await second.getByRole('button', { name: 'Sign in' }).click()
    }
    await expect(second).toHaveURL(/\/login\?returnTo=/)
    await login(old)
    await expect(second).toHaveURL(/\/settings\/account$/)
    await page.getByRole('button', { name: 'Profile' }).click()
    await page.getByRole('link', { name: 'Account' }).click()
    await page.getByLabel('Current password').fill(old)
    await page.getByLabel('New password', { exact: true }).fill(fresh)
    await page.getByLabel('Repeat new password').fill(fresh)
    await page.getByRole('button', { name: 'Change password' }).click()
    await expect(page.getByText('Password changed.')).toBeVisible()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Security' })).toBeVisible()
    await second.getByRole('button', { name: 'Close', exact: true }).click()
    await expect(second).toHaveURL(/\/login$/)
    await login(old)
    await expect(second.getByText('Incorrect email or password.')).toBeVisible()
    await login(fresh)
    await expect(second.getByText('No projects yet')).toBeVisible()
  } finally {
    await other.close()
  }
})
