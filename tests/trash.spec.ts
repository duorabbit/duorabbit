import { mockTrackingHistory } from './tracking-history'
import { expect, test } from '@playwright/test'

test.beforeEach(mockTrackingHistory)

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
  const moving = Promise.withResolvers<undefined>()
  const undoing = Promise.withResolvers<undefined>()
  let current: typeof site & { delete_at?: string } = site
  await page.route('/api/projects', (route) => route.fulfill({ json: [current] }))
  await page.route(path, async (route) => {
    if (route.request().method() === 'DELETE') {
      await moving.promise
      current = { ...site, delete_at: deadline }
    }
    return route.fulfill({ json: current })
  })
  await page.route(path + '/restore', async (route) => {
    await undoing.promise
    expect(route.request().method()).toBe('POST')
    current = site
    return route.fulfill({ json: current })
  })
  await page.goto('/projects/' + site.id + '/settings')
  await page.getByRole('textbox').first().fill('Draft')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(button('Delete project')).toBeVisible()
  await expect(button('Delete project')).toHaveCSS(
    'color',
    await page
      .getByRole('heading', { name: 'Danger zone' })
      .evaluate((el) => getComputedStyle(el).color),
  )
  await button('Delete project').click()
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Cancel').click()
  await expect(page.getByRole('textbox').first()).toHaveValue('Draft')
  await button('Delete project').click()
  await dialog.getByText('Discard').click()
  await expect(dialog).toContainText('7 days')
  const move = dialog.getByRole('button', { name: 'Move to Trash' })
  await expect(move).toHaveCSS(
    'color',
    await button('Cancel').evaluate((el) => getComputedStyle(el).color),
  )
  await move.click()
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('status').filter({ hasText: 'Moving project to Trash…' }),
  ).toBeVisible()
  moving.resolve(undefined)
  await expect(page).toHaveURL('/projects')
  await expect(page.getByText('No active projects')).toBeVisible()
  await expect(button('Trash 1')).toBeVisible()
  // The list reloads behind the notification and shows its own status, "Loading…".
  await expect(
    page.getByRole('status').filter({ hasText: 'Project moved to Trash.' }),
  ).toBeVisible()
  await button('Undo').hover()
  await page.clock.fastForward(9000)
  await button('Undo').focus()
  await page.mouse.move(0, 0)
  await page.clock.fastForward(9000)
  await button('Undo').press('Enter')
  await expect(page.getByRole('status').filter({ hasText: 'Undoing move to Trash…' })).toBeVisible()
  undoing.resolve(undefined)
  await expect(page.getByRole('status').filter({ hasText: 'Project restored.' })).toBeVisible()
  const open = page.getByRole('link', { name: 'Open project' })
  await open.hover()
  await open.focus()
  await page.clock.pauseAt(new Date('2027-01-01T00:01:00Z'))
  await open.blur()
  await page.clock.fastForward(9000)
  await expect(open).toBeVisible()
  await page.mouse.move(0, 0)
  await page.clock.fastForward(7999)
  await expect(open).toBeVisible()
  await page.clock.fastForward(1)
  await expect(page.getByText('Project restored.')).toHaveCount(0)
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
  const restoring = Promise.withResolvers<undefined>()
  const other = { ...site, id: 'a3v5x2mq7tbz', allowed_domains: ['other.example'] }
  const sites = [site, other].map((item, i) => ({ ...item, delete_at: i ? deadline : undefined }))
  await page.route('/api/projects', (route) => route.fulfill({ json: sites }))
  for (const item of sites) {
    const url = '/api/projects/' + item.id
    await page.route(url, (route) => {
      if (route.request().method() === 'DELETE') item.delete_at = deadline
      return route.fulfill({ json: item })
    })
    await page.route(url + '/restore', async (route) => {
      await restoring.promise
      item.delete_at = undefined
      return route.fulfill({ json: item })
    })
  }
  await page.goto('/projects')
  const actions = page.getByRole('button', { name: 'Project actions' })
  await expect(actions).toBeVisible()
  await actions.focus()
  await expect(page.getByRole('tooltip')).toHaveText('Project actions')
  await actions.press('Enter')
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Delete project').click()
  await expect(dialog).toContainText(site.id)
  await expect(dialog).toContainText('shop.example')
  await dialog.getByRole('button', { name: 'Move to Trash' }).click()
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Expand sidebar' }).click()
  await page.getByRole('button', { name: 'Trash 2' }).click()
  await expect(page).toHaveURL('/projects/trash')
  const restore = page.getByRole('button', { name: 'Restore', exact: true })
  await expect(restore).toHaveCount(2)
  await expect(page.locator('time').first()).toContainText('Jan 8, 2027')
  await expect(page.getByText(/7 days left/).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await restore.first().click()
  await expect(page.getByRole('status').filter({ hasText: 'Restoring project…' })).toBeVisible()
  await expect(restore.first()).toHaveAttribute('aria-busy', 'true')
  await expect(restore.last()).toBeDisabled()
  await expect(restore.last()).toHaveAttribute('aria-busy', 'false')
  restoring.resolve(undefined)
  await expect(restore).toHaveCount(1)
  await expect(page.getByText('Project restored.')).toBeVisible()
  expect(await page.getByText('Restoring project…').count()).toBe(0)
  const close = page.getByRole('button', { name: 'Close', exact: true })
  const resize = (height: number) =>
    page.evaluate((height) => {
      const viewport = window.visualViewport
      if (!viewport) throw new Error('Missing visual viewport')
      Object.defineProperty(viewport, 'height', { value: height, configurable: true })
      viewport.dispatchEvent(new Event('resize'))
    }, height)
  await resize(300)
  await expect
    .poll(() => close.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(300)
  await resize(568)
  await close.hover()
  await expect(page.getByRole('tooltip')).toHaveText('Close')
  await close.click()
  await expect(page.getByRole('link', { name: 'Open project' })).toBeHidden()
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
  await expect(page.getByRole('button', { name: 'Restore' })).toHaveAttribute('aria-busy', 'false')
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
  const notice = page.getByRole('status').filter({ hasText: /no longer exists/ })
  await expect(notice).toBeVisible()
  // Hold the dismissal mid-flight so masking cannot pass by waiting for the fade.
  await page.addStyleTag({ content: '* { animation-play-state: paused !important }' })
  await page.getByRole('button', { name: 'Close', exact: true }).press('Enter')
  await expect(notice).toHaveCount(0)
  await expect(page.getByText(/no longer exists/)).toHaveCount(1)
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
  })
  await expect(page.getByText(/no longer exists/)).toHaveCount(0)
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
  await expect(confirm).toHaveAttribute('aria-busy', 'false')
  await expect(page.getByText('Moving project to Trash…')).toBeHidden()
  await context.setOffline(false)
  await expect(confirm).toBeEnabled()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(writes).toBe(0)
})

test('permanent deletion requires an exact name and a fresh check in Trash', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const trashed = { ...site, delete_at: deadline }
  const verifying = Promise.withResolvers<undefined>()
  const erasing = Promise.withResolvers<undefined>()
  const calls: string[] = []
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: calls.includes('POST') ? [] : [trashed] }),
  )
  await page.route(path, async (route) => {
    await verifying.promise
    calls.push(route.request().method())
    return route.fulfill({ json: trashed })
  })
  await page.route(path + '/erase', async (route) => {
    await erasing.promise
    calls.push(route.request().method())
    return route.fulfill({ status: 204 })
  })
  await page.goto('/projects/trash')
  const name = 'Delete permanently'
  const erase = page.getByRole('button', { name })
  const warning = await erase.evaluate((el) => getComputedStyle(el).color)
  await erase.press('Enter')
  const dialog = page.getByRole('dialog')
  for (const text of [site.name, site.id, 'shop.example', 'cannot be undone'])
    await expect(dialog).toContainText(text)
  const input = dialog.getByRole('textbox')
  const submit = dialog.getByRole('button', { name })
  await input.fill('Shop ')
  await expect(submit).toBeDisabled()
  await input.fill('shop')
  await expect(submit).toBeDisabled()
  await input.fill('Shop')
  await expect(submit).toHaveCSS('background-color', warning)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await submit.press('Enter')
  await expect(submit).toHaveAttribute('aria-busy', 'true')
  await expect(submit).toBeDisabled()
  await page.keyboard.press('Enter')
  verifying.resolve(undefined)
  await expect(dialog).toBeHidden()
  await expect(
    page.getByRole('status').filter({ hasText: 'Permanently deleting project…' }),
  ).toBeVisible()
  erasing.resolve(undefined)
  await expect(
    page.getByRole('status').filter({ hasText: 'Project permanently deleted.' }),
  ).toBeVisible()
  await expect(page.getByText('Trash is empty')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Trash', exact: true })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0)
  expect(calls).toEqual(['GET', 'POST'])
})

for (const [reason, updated] of Object.entries({
  restored: site,
  retrashing: { ...site, delete_at: '2027-01-09T00:00:00Z' },
  rename: { ...site, delete_at: deadline, name: 'Other' },
  domains: { ...site, delete_at: deadline, allowed_domains: [] },
  missing: null,
  unavailable: undefined,
  mismatch: { ...site, delete_at: deadline, id: 'a3v5x2mq7tbz' },
})) {
  test('permanent deletion stops after ' + reason, async ({ page }) => {
    let writes = 0
    let checked = false
    const original = { ...site, delete_at: deadline }
    await page.route('/api/projects', (route) =>
      route.fulfill({
        json: checked && updated === null ? [] : checked && updated ? [updated] : [original],
      }),
    )
    await page.route(path, (route) => {
      checked = true
      if (updated === null)
        return route.fulfill({ status: 404, json: { code: 'project_not_found' } })
      if (!updated) return route.fulfill({ status: 500 })
      return route.fulfill({ json: updated })
    })
    await page.route(path + '/erase', (route) => {
      writes++
      return route.fulfill({ status: 204 })
    })
    await page.goto('/projects/trash')
    const name = 'Delete permanently'
    const open = page.getByRole('button', { name })
    await open.click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox').fill('Shop')
    await dialog.getByRole('button', { name }).click()
    await expect(dialog).toHaveCount(0)
    await expect(
      page.getByRole(updated === null ? 'status' : 'alert').filter({
        hasText:
          !updated || reason === 'mismatch'
            ? /no longer exists|server could not complete/
            : /project changed/i,
      }),
    ).toBeVisible()
    if (reason === 'restored' || reason === 'missing')
      await expect(page.getByText('Trash is empty')).toBeVisible()
    else {
      await open.click()
      await expect(dialog.getByRole('textbox')).toHaveValue('')
    }
    expect(writes).toBe(0)
  })
}

test('a lost erase response allows another read without repeating the write', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.setViewportSize({ width: 320, height: 568 })
  const automatic = Promise.withResolvers<undefined>()
  const manual = Promise.withResolvers<undefined>()
  let reads = 0
  let writes = 0
  const original = { ...site, delete_at: deadline }
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: reads >= 3 ? [] : [original] }),
  )
  await page.route(path, async (route) => {
    reads++
    if (reads === 1) return route.fulfill({ json: original })
    if (reads === 2) {
      await automatic.promise
      return route.fulfill({ status: 500 })
    }
    await manual.promise
    return route.fulfill({ status: 404, json: { code: 'project_not_found' } })
  })
  await page.route(path + '/erase', (route) => {
    writes++
    return route.abort()
  })
  await page.goto('/projects/trash')
  const name = 'Delete permanently'
  await page.getByRole('button', { name }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill(site.name)
  await dialog.getByRole('button', { name }).click()
  const checking = page.getByRole('status').filter({ hasText: 'Checking project status…' })
  await expect(checking).toBeVisible()
  automatic.resolve(undefined)
  const warning = page.getByRole('alert')
  await expect(warning).toContainText('couldn’t confirm')
  await page.clock.fastForward(9000)
  await expect(warning).toBeInViewport()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: 'Check again' }).click()
  await expect(checking).toBeVisible()
  await expect(warning).toBeHidden()
  manual.resolve(undefined)
  await expect(page.getByText('Trash is empty')).toBeVisible()
  expect(writes).toBe(1)
  expect(reads).toBe(3)
})

test('erase clears the other tab’s confirmation without fetching a deleted picture', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await other.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await other.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  const trashed = { ...site, delete_at: deadline, has_picture: true }
  let erased = false
  let staleReads = 0
  const png = await page.screenshot()
  await context.route('/api/projects', (route) => route.fulfill({ json: erased ? [] : [trashed] }))
  await context.route(path, (route) => route.fulfill({ json: trashed }))
  await context.route(path + '/picture', (route) => {
    if (erased) staleReads++
    return route.fulfill({ contentType: 'image/png', body: png })
  })
  await context.route(path + '/erase', (route) => {
    erased = true
    return route.fulfill({ status: 204 })
  })
  const name = 'Delete permanently'
  for (const tab of [other, page]) {
    await tab.goto('/projects/trash')
    await tab.getByRole('button', { name }).click()
    const dialog = tab.getByRole('dialog')
    await expect(dialog.locator('img')).toBeVisible()
    await dialog.getByRole('textbox').fill(site.name)
  }
  await page.getByRole('dialog').getByRole('button', { name }).click()
  await expect(other.getByRole('dialog')).toHaveCount(0)
  await expect(other.getByText('Trash is empty')).toBeVisible()
  expect(staleReads).toBe(0)
})

test('restoring in another tab cancels a pending erase check', async ({ page, context }) => {
  const other = await context.newPage()
  await other.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await other.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  const original = { ...site, delete_at: deadline }
  let restored = false
  let writes = 0
  await context.route('/api/projects', (route) =>
    route.fulfill({ json: [restored ? site : original] }),
  )
  await context.route(path + '/restore', (route) => {
    restored = true
    return route.fulfill({ json: site })
  })
  await context.route(path + '/erase', (route) => {
    writes++
    return route.fulfill({ status: 204 })
  })
  const pending = Promise.withResolvers<undefined>()
  await page.route(path, async (route) => {
    await pending.promise
    await route.fulfill({ json: original })
  })
  for (const tab of [other, page]) await tab.goto('/projects/trash')
  const name = 'Delete permanently'
  await page.getByRole('button', { name }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('textbox').fill(site.name)
  const checking = page.waitForRequest(path)
  await dialog.getByRole('button', { name }).click()
  await checking
  await other.getByRole('button', { name: 'Restore', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  pending.resolve(undefined)
  await expect(page.getByText('Trash is empty')).toBeVisible()
  await expect(page.getByText(/another tab/i)).toBeVisible()
  expect(writes).toBe(0)
})

test('the project menu hands focus to the confirmation and gets it back on cancellation', async ({
  page,
}) => {
  await page.route('/api/projects', (route) => route.fulfill({ json: [site] }))
  await page.goto('/projects')
  const actions = page.getByRole('button', { name: 'Project actions', includeHidden: true })
  const dialog = page.getByRole('dialog')
  for (const key of ['Escape', 'Enter']) {
    await actions.press('Enter')
    const backgroundFocus = await actions.evaluateHandle((button) => {
      const events: string[] = []
      button.addEventListener('focus', () => events.push('focus'), { once: true })
      return events
    })
    await dialog.getByRole('button', { name: 'Delete project' }).press('Enter')
    const cancel = dialog.getByRole('button', { name: 'Cancel' })
    await expect(cancel).toBeFocused()
    await page.keyboard.press('Shift+Tab')
    await expect(dialog.getByRole('button', { name: 'Move to Trash' })).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(cancel).toBeFocused()
    expect(await backgroundFocus.jsonValue()).toEqual([])
    await page.keyboard.press(key)
    await expect(actions).toBeFocused()
  }
})

test('removing a project focuses the next row, then the previous row, then the list heading', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 650 })
  await page.addInitScript(() => {
    localStorage.setItem('density', 'compact')
  })
  const sites = ['a', 'b', 'c'].map((letter) => ({
    ...site,
    name: letter,
    id: letter + site.id.slice(1),
    delete_at: deadline,
  }))
  await page.route('/api/projects', (route) => route.fulfill({ json: sites }))
  for (const project of sites) {
    await page.route('/api/projects/' + project.id + '/restore', (route) => {
      sites.splice(sites.indexOf(project), 1)
      return route.fulfill({ json: { ...project, delete_at: undefined } })
    })
  }
  await page.goto('/projects/trash')
  const restore = page.getByRole('button', { name: 'Restore', exact: true })
  await restore.nth(1).press('Enter')
  await expect(restore).toHaveCount(2)
  await expect(restore.last()).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(restore).toHaveCount(1)
  await expect(restore).toBeFocused()
  await page.keyboard.press('Enter')
  const heading = page.getByRole('heading', { name: 'Trash', exact: true })
  await expect(heading).toBeFocused()
  await expect(page.getByText('Project restored.')).toBeVisible()
  await expect
    .poll(() =>
      heading.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === el
      }),
    )
    .toBe(true)
})

test('the name and last action stay reachable above the keyboard in Trash', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  const project = { ...site, name: 'A'.repeat(80), delete_at: deadline }
  await page.route('/api/projects', (route) => route.fulfill({ json: [project] }))
  await page.goto('/projects/trash')
  const name = 'Delete permanently'
  await page.getByRole('button', { name }).click()
  const dialog = page.getByRole('dialog')
  const input = dialog.getByRole('textbox')
  await expect(input).toBeFocused()
  await page.evaluate(() => {
    const viewport = window.visualViewport
    if (!viewport) throw new Error('Missing visual viewport')
    Object.defineProperties(viewport, { height: { value: 220 }, offsetTop: { value: 30 } })
    viewport.dispatchEvent(new Event('resize'))
  })
  await expect.poll(() => dialog.evaluate((el) => el.getBoundingClientRect().bottom)).toBe(250)
  await expect
    .poll(() => input.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(250)
  await input.fill(project.name)
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  const submit = dialog.getByRole('button', { name })
  await expect(submit).toBeFocused()
  await expect
    .poll(() => submit.evaluate((el) => el.getBoundingClientRect().bottom))
    .toBeLessThanOrEqual(250)
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})
