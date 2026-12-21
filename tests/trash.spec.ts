import { expect, test } from '@playwright/test'

const site = {
  id: 'z3v5x2mq7tbz',
  name: 'Shop',
  description: '',
  time_zone: 'UTC',
  allowed_domains: ['shop.example'],
  has_picture: false,
}
const deadline = '2027-01-08T00:00:00Z'
const path = '/api/projects/' + site.id
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2027-01-01T00:00:00Z') })
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
})
test('deleting the selected project protects drafts, clears history and offers Undo', async ({
  page,
}) => {
  let current: typeof site & { delete_at?: string } = site
  await page.route('/api/projects', (route) => route.fulfill({ json: [current] }))
  await page.route(path, (route) => {
    if (route.request().method() === 'DELETE') current = { ...site, delete_at: deadline }
    return route.fulfill({ json: current })
  })
  await page.route(path + '/restore', (route) => {
    expect(route.request().method()).toBe('POST')
    current = site
    return route.fulfill({ json: current })
  })
  await page.goto('/projects/' + site.id + '/settings')
  await page.getByRole('textbox').first().fill('Draft')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('Delete project')).toBeVisible()
  await button('Delete project').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Cancel').click()
  await expect(page.getByRole('textbox').first()).toHaveValue('Draft')
  await button('Delete project').click()
  await dialog.getByText('Discard').click()
  await expect(dialog).toContainText('7 days')
  await dialog.getByRole('button', { name: 'Move to Trash' }).click()
  await expect(page).toHaveURL('/projects')
  await expect(page.getByText('No projects yet')).toBeVisible()
  await expect(button('Trash 1')).toBeVisible()
  await button('Undo').click()
  await expect(page.getByRole('link', { name: /Shop/ })).toBeVisible()
  expect(
    await page.evaluate(() => [
      localStorage.getItem('lastProject'),
      localStorage.getItem('recentProjects'),
    ]),
  ).toEqual([null, null])
})

test('the list identifies duplicates and Trash supports consecutive restores on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const other = { ...site, id: 'a3v5x2mq7tbz', allowed_domains: ['other.example'] }
  const sites = [site, other].map((item, i) => ({ ...item, delete_at: i ? deadline : undefined }))
  await page.route('/api/projects', (route) => route.fulfill({ json: sites }))
  for (const item of sites) {
    const url = '/api/projects/' + item.id
    await page.route(url, (route) => {
      if (route.request().method() === 'DELETE') item.delete_at = deadline
      return route.fulfill({ json: item })
    })
    await page.route(url + '/restore', (route) => {
      item.delete_at = undefined
      return route.fulfill({ json: item })
    })
  }
  await page.goto('/projects')
  const actions = page.getByRole('button', { name: 'Project actions' })
  await expect(actions).toBeVisible()
  await actions.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Delete project').click()
  await expect(dialog).toContainText(site.id)
  await expect(dialog).toContainText('shop.example')
  await dialog.getByRole('button', { name: 'Move to Trash' }).click()
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await page.getByRole('button', { name: 'Trash 2' }).click()
  await expect(page).toHaveURL('/projects/trash')
  const restore = page.getByRole('button', { name: 'Restore', exact: true })
  await expect(restore).toHaveCount(2)
  await expect(page.locator('time').first()).toContainText('Jan 8, 2027')
  await expect(page.getByText(/7 days left/).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await restore.first().click()
  await expect(restore).toHaveCount(1)
  await restore.click()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  await expect(page).toHaveURL('/projects/trash')
  await page.getByRole('link', { name: 'Open project' }).click()
  await expect(page).toHaveURL('/projects/' + other.id + '/settings')
})

test('the deadline refreshes Trash and a failed refresh keeps the expired row until retry', async ({
  page,
}) => {
  let reads = 0
  await page.route('/api/projects', (route) => {
    reads++
    if (reads === 2) return route.fulfill({ status: 500 })
    return route.fulfill({
      json: reads === 1 ? [{ ...site, delete_at: '2027-01-01T00:00:10Z' }] : [],
    })
  })
  await page.goto('/projects/trash')
  await expect(page.getByText(/1 minute left/)).toBeVisible()
  await page.clock.fastForward(10000)
  await expect(page.getByRole('alert')).toContainText('The server could not complete')
  await expect(page.getByText(/recovery period has ended/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Restore' })).toBeDisabled()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Trash is empty')).toBeVisible()
})

test('a lost Restore response on a direct link is checked again without replaying the write', async ({
  page,
}) => {
  let writes = 0
  let reads = 0
  const trashed = { ...site, delete_at: deadline }
  await page.route('/api/projects', (route) => route.fulfill({ json: [writes ? site : trashed] }))
  await page.route(path, (route) => {
    reads++
    if (reads === 2) return route.fulfill({ status: 500 })
    return route.fulfill({ json: writes ? site : trashed })
  })
  await page.route(path + '/restore', (route) => {
    writes++
    return route.abort()
  })
  await page.goto('/projects/' + site.id + '/settings')
  await page.getByRole('button', { name: 'Restore' }).click()
  const check = page.getByRole('button', { name: 'Check again' })
  await expect(check).toBeVisible()
  expect(reads).toBe(2)
  await check.click()
  await expect(page.getByRole('textbox').first()).toHaveValue(site.name)
  expect(writes).toBe(1)
})

test('a project already gone during Restore is removed from Trash with an explanation', async ({
  page,
}) => {
  let gone = false
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: gone ? [] : [{ ...site, delete_at: deadline }] }),
  )
  await page.route(path + '/restore', (route) => {
    gone = true
    return route.fulfill({ status: 404, json: { code: 'project_not_found' } })
  })
  await page.goto('/projects/trash')
  await page.getByRole('button', { name: 'Restore' }).click()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  await expect(page.getByText(/no longer exists/)).toBeVisible()
})

test('another tab moving the project to Trash cancels a stale confirmation', async ({
  page,
  context,
}) => {
  let current: typeof site & { delete_at?: string } = site
  let writes = 0
  await context.route('/api/projects', (route) => route.fulfill({ json: [current] }))
  await context.route(path, (route) => {
    if (route.request().method() === 'DELETE') {
      writes++
      current = { ...site, delete_at: deadline }
    }
    return route.fulfill({ json: current })
  })
  const other = await context.newPage()
  await other.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await other.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  for (const tab of [page, other]) {
    await tab.goto('/projects/' + site.id + '/settings')
    await tab.getByRole('button', { name: 'Delete project' }).click()
  }
  await other.getByRole('button', { name: 'Move to Trash' }).click()
  await expect(other).toHaveURL('/projects')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByText('This project is in Trash')).toBeVisible()
  expect(writes).toBe(1)
})

test('a masked confirmation cannot submit and offline deletion is never queued', async ({
  page,
  context,
}) => {
  let writes = 0
  await page.route('/api/projects', (route) => route.fulfill({ json: [site] }))
  await page.route(path, (route) => {
    if (route.request().method() !== 'GET') writes++
    return route.fulfill({ json: site })
  })
  await page.goto('/projects/' + site.id + '/settings')
  await page.getByRole('button', { name: 'Delete project' }).click()
  const confirm = page.getByRole('button', { name: 'Move to Trash' })
  await expect(confirm).toBeVisible()
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
  })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.keyboard.press('Enter')
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }))
  })
  await expect(confirm).toBeVisible()
  await context.setOffline(true)
  await expect(confirm).toBeDisabled()
  await context.setOffline(false)
  await expect(confirm).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toBe(0)
})
