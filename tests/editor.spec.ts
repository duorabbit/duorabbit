import { expect, test } from '@playwright/test'

const project = {
  id: 'z3v5x2mq7tbz',
  name: 'Orchard',
  description: 'Trees',
  time_zone: 'Europe/Kyiv',
  allowed_domains: ['example.org'],
  has_picture: false,
}
const endpoint = '/api/projects/' + project.id
const path = '/projects/' + project.id + '/settings'
test.beforeEach(async ({ page }) => {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: [project] }))
  await page.route(endpoint, (route) => route.fulfill({ json: project }))
})
test('General checks controls before trimming and counts Unicode characters', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto(path)
  const name = page.getByLabel('Project name')
  await expect(name).toHaveValue('Orchard')
  await name.fill('Orchard\t')
  const save = page.getByRole('button', { name: 'Save changes' })
  await save.click()
  await expect(name).toBeFocused()
  await expect(name).toHaveAttribute('aria-invalid', 'true')
  await name.fill('🐇'.repeat(100))
  const description = page.getByLabel('Description')
  await description.fill('a'.repeat(501))
  await save.click()
  await expect(description).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: 'Discard' }).click()
  await expect(description).toHaveValue('Trees')
  await expect(save).toHaveCount(0)
})
test('a fresh comparison protects concurrent changes and an explicit overwrite keeps Tracking', async ({
  page,
}) => {
  let current = { ...project }
  const writes: unknown[] = []
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'PUT') {
      writes.push(route.request().postDataJSON())
      current = { ...current, name: 'Pear', description: '🐇'.repeat(500) }
    }
    return route.fulfill({ json: current })
  })
  await page.goto(path)
  await page.getByLabel('Project name').fill(' Pear ')
  await page.getByLabel('Description').fill('  ' + '🐇'.repeat(500) + '  ')
  current = { ...current, time_zone: 'UTC' }
  await page.keyboard.press('Control+s')
  await expect(page.getByText('Reload latest')).toBeVisible()
  expect(writes).toEqual([])
  await page.getByRole('button', { name: 'Overwrite' }).click()
  await expect(page.getByLabel('Project name')).toHaveValue('Pear')
  expect(writes).toEqual([
    {
      name: 'Pear',
      description: '🐇'.repeat(500),
      time_zone: 'UTC',
      allowed_domains: ['example.org'],
    },
  ])
})
test('Appearance keeps the draft and Back waits for a confirmed save', async ({ page }) => {
  await page.goto('/projects')
  await page.getByRole('link', { name: /Orchard/ }).click()
  const name = page.getByLabel('Project name')
  await name.fill('Pear')
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page.getByRole('link', { name: 'Back to app' }).click()
  await expect(name).toHaveValue('Pear')
  await page.getByRole('button', { name: 'All projects' }).click()
  const dialog = page.getByRole('dialog', { name: 'Unsaved changes' })
  await expect(dialog).toBeVisible()
  await dialog.getByText('Cancel').click()
  await expect(name).toHaveValue('Pear')
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: route.request().method() === 'PUT' ? { ...project, name: 'Pear' } : project,
    }),
  )
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: [{ ...project, name: 'Pear' }] }),
  )
  await page.getByRole('button', { name: 'All projects' }).click()
  await dialog.getByText('Save changes').click()
  await expect(page).toHaveURL('/projects')
  await expect(page.getByRole('link', { name: /Pear/ })).toBeVisible()
  await page.getByRole('link', { name: /Pear/ }).click()
  await name.fill('Grape')
  await page.goBack()
  await expect(dialog).toBeVisible()
  await dialog.getByText('Discard').click()
  await expect(page).toHaveURL('/projects')
})

test('offline editing and a lost response never queue or repeat the write', async ({
  page,
  context,
}) => {
  let writes = 0
  let checks = 0
  await page.route(endpoint, (route) => {
    if (route.request().method() === 'PUT') {
      writes++
      return route.abort()
    }
    if (writes) checks++
    return route.fulfill({ json: checks > 1 ? { ...project, description: '' } : project })
  })
  await page.goto(path)
  const field = page.getByLabel('Description')
  await expect(field).toHaveValue('Trees')
  await context.setOffline(true)
  await field.fill('')
  const save = page.getByRole('button', { name: 'Save changes' })
  await expect(save).toBeDisabled()
  await context.setOffline(false)
  await expect(save).toBeEnabled()
  expect(writes).toBe(0)
  await save.click()
  await expect(page.getByText('Check again')).toBeVisible()
  expect(checks).toBe(1)
  await page.getByText('Check again').click()
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
  expect(writes).toBe(1)
  expect(checks).toBe(2)
})
