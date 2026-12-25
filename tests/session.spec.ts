import { setHidden } from './visibility'
import { watchZoneMotion } from './zone-motion'
import { expect, test, type Page } from '@playwright/test'

const owner = 'owner@example.org'
const expired = { status: 401, json: { code: 'unauthenticated' } }

test.beforeEach(async ({ context }) => {
  await context.route('/api/**', (route) => route.abort())
  await context.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await context.route('/api/me', (route) => route.fulfill({ json: { email: owner } }))
  await context.route('/api/projects', (route) => route.fulfill({ json: [] }))
})

test('sign out from an empty workspace requires confirmation and an explicit retry', async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark' })
  let attempts = 0
  await page.route('/api/logout', (route) =>
    route.fulfill({ status: ++attempts === 1 ? 503 : 204 }),
  )
  await page.goto('/')
  await page.getByRole('button', { name: 'Profile' }).click()
  await expect(page.getByRole('dialog')).toContainText(owner)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const button = page.getByRole('button', { name: 'Log out' })
  await button.click()
  await context.setOffline(true)
  await button.click()
  await expect(page.getByRole('alert')).toContainText('offline')
  await context.setOffline(false)
  await expect(button).toBeEnabled()
  expect(attempts).toBe(0)
  await button.click()
  await expect(page.getByRole('alert')).toContainText('Could not confirm')
  await button.press('Enter')
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByText(owner).or(page.getByTitle(owner))).toHaveCount(0)
  expect(attempts).toBe(2)
})

test('a protected 401 ends both sessions even while me still returns success', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByTitle(owner)).toBeVisible()
  let checks = 0
  await page.route('/api/projects', (route) => {
    checks++
    return route.fulfill(expired)
  })
  await page.goto('/')
  for (const tab of [page, other]) {
    await expect(tab.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    await expect(tab.getByText(owner).or(tab.getByTitle(owner))).toHaveCount(0)
  }
  expect(checks).toBe(1)
})

test('returning to a background tab keeps private data hidden until a fresh check', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByTitle(owner)).toBeVisible()
  const ready = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await ready.promise
    await route.fulfill(expired)
  })
  await setHidden(page, true)
  await expect(page.getByText(owner).or(page.getByTitle(owner))).toBeHidden()
  await setHidden(page, false)
  await expect(page.getByRole('status')).toHaveText('Loading…')
  await expect(page.getByText(owner).or(page.getByTitle(owner))).toBeHidden()
  ready.resolve(undefined)
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
})

test('sign-out cancels a late login confirmation and Back cannot restore projects', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.getByTitle(owner)).toBeVisible()
  await other.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await page.goto('/projects#previous')
  await expect(page.getByTitle(owner)).toBeVisible()
  await page.route('/api/me', (route) => route.fulfill(expired))
  await page.goto('/')
  await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
  const email = page.getByLabel('Email')
  const password = page.getByLabel('Password', { exact: true })
  async function signIn() {
    await email.fill(owner)
    await password.fill('example password')
    await password.press('Enter')
  }
  await expect(email).toBeVisible()
  const pending = Promise.withResolvers<undefined>()
  await page.route(
    '/api/me',
    async (route) => {
      await pending.promise
      await route.fulfill({ json: { email: owner } })
    },
    { times: 1 },
  )
  const checking = page.waitForRequest('**/api/me')
  await signIn()
  const confirmation = await checking
  const cancelled = page.waitForEvent('requestfailed', (request) => request === confirmation)
  await other.getByRole('button', { name: 'Profile' }).click()
  await other.getByRole('button', { name: 'Log out' }).click()
  await other.getByRole('button', { name: 'Log out' }).click()
  await expect(email).toHaveValue('')
  await expect(password).toHaveValue('')
  pending.resolve(undefined)
  await cancelled
  await expect(email).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByText(owner).or(page.getByTitle(owner))).toHaveCount(0)
  await page.route('/api/me', (route) => route.fulfill({ json: { email: owner } }))
  await signIn()
  await expect(page.getByTitle(owner)).toBeVisible()
})

for (const screen of ['Projects', 'Appearance']) {
  test(`another tab signing out discards the draft on ${screen} before the next login`, async ({
    page,
    context,
  }) => {
    await page.goto('/')
    const create = page.getByRole('button', { name: 'New project' })
    await create.click()
    const name = page.getByLabel('Project name')
    await name.fill('Private draft')
    if (screen === 'Appearance') {
      await page.getByRole('button', { name: 'Profile' }).click()
      await page.getByRole('link', { name: 'Settings', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Appearance' })).toBeVisible()
    }
    const other = await context.newPage()
    await other.route('/api/logout', (route) => route.fulfill({ status: 204 }))
    await other.goto('/')
    await other.getByRole('button', { name: 'Profile' }).click()
    await other.getByRole('button', { name: 'Log out' }).click()
    await other.getByRole('button', { name: 'Log out' }).click()
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(name).toHaveCount(0)
    await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
    await page.getByLabel('Email').fill(owner)
    await page.getByLabel('Password', { exact: true }).fill('example password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await create.click()
    await expect(name).toHaveValue('')
  })
}
for (const outcome of ['401', 'success']) {
  test(`a new login with the same email supersedes a pending ${outcome} in another tab`, async ({
    page,
    context,
  }) => {
    const release = Promise.withResolvers<undefined>()
    const started = page.waitForRequest('**/api/projects')
    await page.route(
      '/api/projects',
      async (route) => {
        await release.promise
        await route.fulfill(
          outcome === '401'
            ? expired
            : {
                json: [
                  {
                    id: 'z3v5x2mq7tbz',
                    name: 'Private project',
                    description: '',
                    allowed_domains: [],
                    time_zone: 'UTC',
                    has_picture: false,
                  },
                ],
              },
        )
      },
      { times: 1 },
    )
    await page.goto('/')
    const old = await started
    const cancelled = page.waitForEvent('requestfailed', (req) => req === old)
    const other = await context.newPage()
    await other.route('/api/me', (route) => route.fulfill(expired), { times: 1 })
    await other.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
    await other.goto('/')
    await other.getByLabel('Email').fill(owner)
    await other.getByLabel('Password', { exact: true }).fill('example password')
    await other.getByRole('button', { name: 'Sign in' }).click()
    await expect(other.getByTitle(owner)).toBeVisible()
    await expect(page.getByText('No projects yet')).toBeVisible()
    release.resolve(undefined)
    await cancelled
    await expect(page.getByText('Private project')).toHaveCount(0)
    await expect(other.getByTitle(owner)).toBeVisible()
  })
}

test('a forbidden sign-out preserves the session and explains the denial', async ({ page }) => {
  await page.route('/api/logout', (route) => route.fulfill({ status: 403 }))
  await page.goto('/')
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('button', { name: 'Log out' }).click()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('alert')).toContainText('permission')
  await page.keyboard.press('Escape')
  await expect(page.getByTitle(owner)).toBeVisible()
})

test('a delayed sign-out signal cannot end the next session', async ({ page, context }) => {
  const other = await context.newPage()
  await other.route('/api/logout', (route) => route.fulfill({ status: 204 }))
  await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
  for (const tab of [page, other]) {
    await tab.goto('/')
    await expect(tab.getByText('No projects yet')).toBeVisible()
  }
  // Replay the real browser message without depending on its format.
  const replay = await other.evaluateHandle(() => {
    // eslint-disable-next-line @typescript-eslint/unbound-method -- replay binds the original sender with call
    const original = BroadcastChannel.prototype.postMessage
    const pending: (() => void)[] = []
    BroadcastChannel.prototype.postMessage = function (value: unknown) {
      pending.push(() => {
        original.call(this, value)
      })
      original.call(this, value)
    }
    return () => {
      BroadcastChannel.prototype.postMessage = original
      for (const send of pending) send()
      return pending.length
    }
  })
  await other.getByRole('button', { name: 'Profile' }).click()
  await other.getByRole('button', { name: 'Log out' }).click()
  await other.getByRole('button', { name: 'Log out' }).click()
  await page.getByLabel('Email').fill(owner)
  await page.getByLabel('Password', { exact: true }).fill('example password')
  await page.getByRole('button', { name: 'Sign in' }).click()
  for (const tab of [page, other]) await expect(tab.getByText('No projects yet')).toBeVisible()
  expect(await replay.evaluate((send) => send())).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(page.getByLabel('Project name')).toBeVisible()
})

for (const width of [320, 1280]) {
  test(`offline editing and history preserve the draft at ${String(width)}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 568 })
    await page.goto('/')
    await page.getByRole('button', { name: 'New project' }).click()
    const name = page.getByLabel('Project name')
    await name.fill('Private')
    const requests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/api/'))
        requests.push(request.method() + ' ' + new URL(request.url()).pathname)
    })
    await context.setOffline(true)
    const offline = page.getByRole('status').filter({ hasText: /^Offline$/ })
    await expect(offline).toBeInViewport()
    await expect(name).toBeFocused()
    await name.press('End')
    await name.pressSequentially(' draft')
    await page.evaluate(() => {
      history.pushState({}, '', '#draft')
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }))
    })
    await expect(name).toBeHidden()
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
    )
    await page.goBack()
    await expect(name).toBeHidden()
    await expect(offline).toBeVisible()
    expect(requests).toEqual([])
    await context.setOffline(false)
    await expect(name).toBeVisible()
    await expect(name).toHaveValue('Private draft')
    await expect(offline).toHaveCount(0)
    expect(requests).toEqual(['GET /api/setup', 'GET /api/me'])
  })
}

for (const width of [320, 1280]) {
  test(`returning offline waits for manual access recovery before refreshing stale data at ${String(width)}px`, async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width, height: 568 })
    await page.clock.setFixedTime(new Date('2026-01-01T00:00:00Z'))
    await page.goto('/')
    await page.getByRole('button', { name: 'New project' }).click()
    const name = page.getByLabel('Project name')
    await name.fill('My draft')
    const requests: string[] = []
    page.on('request', (request) => {
      if (request.url().includes('/api/')) requests.push(new URL(request.url()).pathname)
    })
    await page.route('/api/me', (route) => route.fulfill({ status: 503 }), { times: 1 })
    await setHidden(page, true)
    await context.setOffline(true)
    await page.clock.setFixedTime(new Date('2026-01-01T00:02:00Z'))
    await setHidden(page, false)
    await expect(name).toBeHidden()
    await expect(page.getByRole('status')).toHaveText('Offline')
    expect(requests).toEqual([])
    await context.setOffline(false)
    await expect(page.getByRole('alert')).toContainText('could not complete')
    await context.setOffline(true)
    await expect(page.getByRole('status')).toHaveText('Offline')
    await context.setOffline(false)
    await expect(page.getByRole('status')).toHaveCount(0)
    await expect(name).toBeHidden()
    expect(requests).toEqual(['/api/setup', '/api/me'])
    const retry = page.getByRole('button', { name: 'Try again' })
    await expect(retry).toBeFocused()
    await retry.press('Enter')
    await expect(name).toBeVisible()
    await expect(name).toHaveValue('My draft')
    await expect
      .poll(() => requests)
      .toEqual(['/api/setup', '/api/me', '/api/setup', '/api/me', '/api/projects'])
  })
}

for (const outcome of ['expired', 'changed']) {
  test(`reconnecting with the session ${outcome} discards the masked draft`, async ({
    page,
    context,
  }) => {
    await page.goto('/')
    const create = page.getByRole('button', { name: 'New project' })
    await create.click()
    const name = page.getByLabel('Project name')
    await name.fill('Private draft')
    await context.setOffline(true)
    await setHidden(page, true)
    await setHidden(page, false)
    await expect(name).toBeHidden()
    await page.route(
      '/api/me',
      (route) =>
        route.fulfill(outcome === 'expired' ? expired : { json: { email: 'another@example.org' } }),
      { times: 1 },
    )
    await context.setOffline(false)
    if (outcome === 'expired') {
      await expect(page.getByLabel('Email')).toBeVisible()
      await expect(name).toHaveCount(0)
      await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
      await page.getByLabel('Email').fill(owner)
      await page.getByLabel('Password', { exact: true }).fill('example password')
      await page.getByRole('button', { name: 'Sign in' }).click()
      await create.click()
    } else {
      await expect(page.getByTitle('another@example.org')).toBeVisible()
      await expect(page).toHaveURL('/projects/new')
    }
    await expect(name).toHaveValue('')
  })
}

test('a paused project retry waits for the access response after reconnect', async ({
  page,
  context,
}) => {
  await page.clock.install()
  let reads = 0
  await page.route('/api/projects', (route) => {
    reads++
    return reads === 1 ? route.fulfill({ status: 503 }) : route.fulfill({ json: [] })
  })
  const failed = page.waitForResponse('**/api/projects')
  await page.goto('/')
  await failed
  await context.setOffline(true)
  await setHidden(page, true)
  await page.clock.fastForward(2000)
  await setHidden(page, false)
  await expect(page.getByRole('status')).toHaveText('Offline')
  const release = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await release.promise
    await route.fulfill({ json: { email: owner } })
  })
  const checking = page.waitForRequest('**/api/me')
  await context.setOffline(false)
  await checking
  await page.clock.fastForward(2000)
  await expect(page.getByText(owner).or(page.getByTitle(owner))).toBeHidden()
  expect(reads).toBe(1)
  release.resolve(undefined)
  await expect(page.getByText('No projects yet')).toBeVisible()
  expect(reads).toBe(2)
})

for (const source of ['history', 'background'])
  test(`a second return from ${source} replaces a pending session check`, async ({ page }) => {
    await page.goto('/')
    await expect(page.getByTitle(owner)).toBeVisible()
    const first = Promise.withResolvers<undefined>()
    const delivered = Promise.withResolvers<undefined>()
    let checks = 0
    await page.route('/api/me', async (route) => {
      if (++checks === 1) {
        await first.promise
        await route.fulfill({ json: { email: owner } })
        delivered.resolve(undefined)
        return
      }
      return route.fulfill(expired)
    })
    for (const count of [1, 2]) {
      if (source === 'history') {
        await page.evaluate(() => {
          history.pushState({}, '', '#later')
        })
        await page.goBack()
      } else {
        await setHidden(page, true)
        await setHidden(page, false)
      }
      await expect.poll(() => checks).toBe(count)
    }
    await expect(page.getByLabel('Email')).toBeVisible()
    first.resolve(undefined)
    await delivered.promise
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.getByText(owner).or(page.getByTitle(owner))).toHaveCount(0)
    expect(checks).toBe(2)
  })

test('a pending return removes the open dialog and its keyboard controls', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Profile' }).press('Enter')
  await expect(page.getByRole('dialog')).toContainText(owner)
  await page.getByRole('button', { name: 'Theme System' }).press('Enter')
  await expect(page.getByRole('menuitemradio', { name: 'System' })).toBeFocused()
  const release = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await release.promise
    await route.fulfill(expired)
  })
  await setHidden(page, true)
  await setHidden(page, false)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('Loading…')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitemradio')).toHaveCount(0)
  await expect(page.getByText(owner).or(page.getByTitle(owner))).toBeHidden()
  expect(await page.locator('body').ariaSnapshot()).not.toContain(owner)
  release.resolve(undefined)
  await expect(page).toHaveURL('/login')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

test('the sidebar remembers desktop collapse and keeps reports unavailable', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL('/projects')
  for (const name of ['Overview', 'Sources', 'Pages', 'Audience']) {
    const report = page.getByRole('button', { name, exact: true })
    await expect(report).toBeDisabled()
    await expect(report).toHaveAccessibleDescription(name + ' · Coming soon')
    await report.focus()
    await expect(page.getByRole('tooltip')).toContainText(name + ' · Coming soon')
    await report.press('Enter')
    await expect(page).toHaveURL('/projects')
    await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible()
  }
  await expect(page.getByText('Live now')).toContainText('—')
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Expand sidebar' })).toBeVisible()
  await page.keyboard.press('Control+Backslash')
  await expect(page.getByRole('button', { name: 'Collapse sidebar' })).toBeVisible()
})

test('tablet navigation overlays the page and returns focus on Escape', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 700 })
  await page.goto('/')
  const trigger = page.getByRole('button', { name: 'Expand sidebar' })
  const heading = page.getByRole('heading', { name: 'Projects', exact: true, includeHidden: true })
  await expect(heading).toBeVisible()
  const before = await heading.boundingBox()
  await trigger.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Navigation' })).toContainText('Live now')
  expect(await heading.boundingBox()).toEqual(before)
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

test('profile changes theme and allows cancelling sign out with the keyboard', async ({ page }) => {
  await page.goto('/')
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Profile' })
  await expect(dialog).toContainText(owner)
  const theme = dialog.getByRole('button', { name: 'Theme System' })
  await expect(dialog.getByRole('link', { name: 'Account' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(dialog.getByRole('link', { name: 'Settings' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(theme).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('menuitemradio', { name: 'System', checked: true })).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(theme).toBeFocused()
  await page.keyboard.press('Space')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Theme Warm' })).toBeFocused()
  await expect(page.getByRole('menuitemradio')).toHaveCount(0)
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(40, 37, 33)')
  await page.keyboard.press('ArrowDown')
  await expect(dialog.getByRole('button', { name: 'Help' })).toBeFocused()
  await page.keyboard.press('ArrowDown')
  await expect(dialog.getByRole('button', { name: 'Log out' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('dialog', { name: 'Log out?' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(profile).toBeFocused()
})

test('a collapsed report explains availability on focus and hides on session checks', async ({
  page,
}) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Collapse sidebar' }).click()
  const sources = page.getByRole('button', { name: 'Sources' })
  await sources.focus()
  await expect(page.getByRole('tooltip')).toContainText('Coming soon')
  await setHidden(page, true)
  await expect(page.getByRole('tooltip')).toHaveCount(0)
})

test('the breadcrumb follows the project form at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  const trail = page.getByRole('navigation', { name: 'Breadcrumb' })
  await expect(trail).toHaveText('All projects')
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(trail).toContainText('New project')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(trail).toHaveText('All projects')
})

test.describe('time zone on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 568 }, timezoneId: 'Europe/Paris' })

  test('access checks close search while preserving only the confirmed session draft', async ({
    page,
    context,
  }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'New project' }).tap()
    const zone = page.getByLabel('Time zone', { exact: true })
    const search = page.getByRole('combobox', { name: 'Find a time zone' })
    const fades = await watchZoneMotion(zone)
    await zone.tap()
    await search.fill('Tokyo')
    await page.getByRole('option', { name: /Asia\/Tokyo/ }).tap()
    await expect(zone).toContainText('Asia/Tokyo')
    await expect(zone).toContainText('UTC+09:00')
    await expect.poll(fades).toBe(1)
    await expect(zone).toBeFocused()
    await zone.tap()
    await search.fill('London')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
    await setHidden(page, true)
    await expect(page.getByRole('listbox', { includeHidden: true })).toHaveCount(0)
    await expect(search).toHaveCount(0)
    await expect(page.locator('body')).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(page.locator('[inert] :focus')).toHaveCount(0)
    await setHidden(page, false)
    await expect(zone).toBeVisible()
    await expect(zone).toContainText('Asia/Tokyo')
    await expect(zone).toContainText('UTC+09:00')
    await expect.poll(fades).toBe(1)
    await expect(zone).toHaveAttribute('aria-expanded', 'false')
    await zone.tap()
    await expect(search).toHaveValue('')
    await search.fill('London')
    await page.getByRole('option', { name: /Europe\/London/ }).tap()
    await expect(zone).toContainText('Europe/London')
    await expect.poll(fades).toBe(2)
    await zone.tap()
    await search.fill('Tokyo')
    const other = await context.newPage()
    await other.route('/api/projects', (route) => route.fulfill(expired))
    await other.goto('/')
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.getByRole('listbox', { includeHidden: true })).toHaveCount(0)
    await expect(zone).toHaveCount(0)
    await other.close()
    await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
    await page.getByLabel('Email').fill(owner)
    await page.getByLabel('Password', { exact: true }).fill('example password')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await page.getByRole('button', { name: 'New project' }).tap()
    await expect(zone).toContainText('Europe/Paris')
    await zone.tap()
    await expect(search).toHaveValue('')
  })
})

for (const motion of ['normal', 'system', 'Appearance']) {
  test(`New project preserves the draft without replaying its entrance with ${motion} motion`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: motion === 'system' ? 'reduce' : 'no-preference' })
    if (motion === 'Appearance') {
      await page.goto('/settings/appearance')
      await page.getByRole('radio', { name: 'On', exact: true }).press('Space')
    }
    await page.goto('/projects')
    const entrances = await page.evaluateHandle(() => {
      const starts: string[] = []
      document.addEventListener('animationstart', (event) => {
        const target = event.target
        if (target instanceof Element && target.querySelector('h1')?.textContent === 'New project')
          starts.push(event.animationName)
      })
      return starts
    })
    await page.getByRole('button', { name: 'New project' }).click()
    const name = page.getByLabel('Project name')
    await name.fill('Draft')
    const zone = page.getByLabel('Time zone', { exact: true })
    await zone.click()
    await page.getByRole('combobox', { name: 'Find a time zone' }).fill('Tokyo')
    await page.getByRole('option', { name: /Asia\/Tokyo/ }).click()
    await page.getByLabel('Restrict to specific domains').check()
    const domains = page.getByLabel('Add domains')
    await domains.fill('example.org')
    await domains.press('Enter')
    const count = motion === 'normal' ? 1 : 0
    expect(await entrances.jsonValue()).toHaveLength(count)
    await setHidden(page, true)
    await expect(name).toBeHidden()
    await setHidden(page, false)
    await expect(name).toBeVisible()
    await expect(name).toHaveValue('Draft')
    await expect(zone).toContainText('Asia/Tokyo')
    await expect(page.getByRole('button', { name: 'Remove example.org' })).toBeVisible()
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              resolve()
            }),
          ),
        ),
    )
    expect(await entrances.jsonValue()).toHaveLength(count)
  })
}

test('the profile stays beside its trigger and dismisses without blocking the workspace', async ({
  page,
}) => {
  const email = 'a'.repeat(60) + '@example.org'
  await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
  await page.goto('/')
  const trigger = page.getByRole('button', { name: 'Profile' })
  const panel = page.getByRole('dialog', { name: 'Profile' })
  await trigger.click()
  await expect(panel.getByText(email, { exact: true })).toBeVisible()
  const button = await trigger.boundingBox()
  await expect
    .poll(async () => {
      const box = await panel.boundingBox()
      return box && button && Math.round(box.x - button.x - button.width)
    })
    .toBe(8)
  await trigger.click()
  await expect(panel).toBeHidden()
  await page.setViewportSize({ width: 768, height: 300 })
  await trigger.click()
  const rail = await trigger.boundingBox()
  await expect
    .poll(async () => {
      const box = await panel.boundingBox()
      return box && rail && Math.round(box.x - rail.x - rail.width)
    })
    .toBe(8)
  await expect(panel).toBeInViewport({ ratio: 1 })
  await page.mouse.click(740, 100)
  await expect(panel).toBeHidden()
})

test('profile motion follows browser and Appearance preferences', async ({ page }) => {
  await page.goto('/')
  const trigger = page.getByRole('button', { name: 'Profile' })
  const panel = page.getByRole('dialog', { name: 'Profile' })
  await trigger.click()
  await expect(panel).toHaveCSS('animation-duration', '0.15s')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect(panel).toHaveCSS('animation-duration', '0s')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('link', { name: 'Settings', exact: true }).click()
  await page
    .getByRole('group', { name: 'Reduce motion' })
    .getByRole('radio', { name: 'On' })
    .check()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await trigger.click()
  await expect(panel).toHaveCSS('animation-duration', '0s')
})

test('Tab leaves the desktop profile and closes it', async ({ page }) => {
  await page.goto('/')
  const profile = page.getByRole('button', { name: 'Profile' })
  await profile.press('Enter')
  await page.keyboard.press('ArrowUp')
  await expect(page.getByRole('button', { name: 'Log out' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(profile).toHaveAttribute('aria-expanded', 'false')
  await expect(profile).not.toBeFocused()
})

test('replacing the profile trigger at the phone breakpoint dismisses its panel', async ({
  page,
}) => {
  await page.setViewportSize({ width: 767, height: 540 })
  await page.goto('/')
  const trigger = page.getByRole('button', { name: 'Profile' })
  await trigger.click()
  const panel = page.getByRole('dialog', { name: 'Profile' })
  await expect(panel).toHaveCSS('bottom', '0px')
  await page.setViewportSize({ width: 768, height: 540 })
  await expect(panel).toBeHidden()
  await trigger.click()
  await expect(panel).toBeInViewport({ ratio: 1 })
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})

async function mockRestore(page: Page) {
  const project = {
    id: 'z3v5x2mq7tbz',
    name: 'Shop',
    description: '',
    time_zone: 'UTC',
    allowed_domains: ['shop.example'],
    has_picture: false,
  }
  let restored = false
  const delete_at = new Date(Date.now() + 86400000).toISOString()
  await page.route('/api/projects', (route) =>
    route.fulfill({ json: [restored ? project : { ...project, delete_at }] }),
  )
  await page.route('/api/projects/*/restore', (route) => {
    restored = true
    return route.fulfill({ json: project })
  })
}

for (const surface of ['email tooltip', 'profile dialog', 'restore notification']) {
  for (const event of ['access check', 'logout in another tab']) {
    test(`${event} immediately hides the open ${surface}`, async ({ page, context }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      const other = event === 'logout in another tab' ? await context.newPage() : undefined
      if (other) {
        await other.route('/api/logout', (route) => route.fulfill({ status: 204 }))
        await other.goto('/')
        await other.getByRole('button', { name: 'Profile' }).click()
        await other.getByRole('button', { name: 'Log out' }).click()
      }

      const profile = page.getByRole('button', { name: 'Profile' })
      const draft = page.getByLabel('Project name')
      const toast = surface === 'restore notification'
      if (toast) await mockRestore(page)
      await page.goto(toast ? '/projects/trash' : '/projects/new')
      // Hold any entrance animation mid-flight, even while signing out in the other tab.
      await page.addStyleTag({
        content: '* { animation-play-state: paused !important; animation-delay: -80ms !important }',
      })
      if (toast) {
        await page.getByRole('button', { name: 'Restore' }).click()
        await expect(
          page.getByRole('status').filter({ hasText: 'Project restored.' }),
        ).toBeVisible()
        const link = page.getByRole('link', { name: 'Open project' })
        await link.focus()
        await expect(link).toBeFocused()
      } else {
        await draft.fill('Private draft')
        if (surface === 'email tooltip') {
          await profile.hover()
          await expect(page.getByRole('tooltip')).toContainText(owner)
        } else {
          await profile.click()
          await expect(page.getByRole('dialog')).toContainText(owner)
          await page.getByRole('link', { name: 'Account' }).focus()
        }
      }

      const gate = Promise.withResolvers<undefined>()
      if (other) {
        await other.getByRole('button', { name: 'Log out' }).click()
        await expect(page.getByLabel('Email')).toBeVisible()
      } else {
        await page.route('/api/me', async (route) => {
          await gate.promise
          await route.fulfill({ json: { email: owner } })
        })
        const checking = page.waitForRequest('**/api/me')
        await setHidden(page, true)
        expect(await page.getByRole('tooltip').count()).toBe(0)
        await setHidden(page, false)
        await checking
        await expect(page.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible()
      }
      expect(
        await page
          .getByText(/owner@example.org|Project restored\.|Open project/)
          .filter({ visible: true })
          .count(),
      ).toBe(0)
      expect(await page.locator('body').ariaSnapshot()).not.toMatch(
        /owner@example.org|Private draft|Open project|Project restored|Profile/,
      )
      expect(await page.getByRole('dialog').count()).toBe(0)
      expect(await page.getByRole('tooltip').count()).toBe(0)
      expect(
        await page.evaluate(
          () => document.activeElement?.closest('[inert], [aria-hidden="true"]') === null,
        ),
      ).toBe(true)
      if (other) {
        await expect(draft).toHaveCount(0)
        await expect(page.getByTitle(owner)).toHaveCount(0)
        await page.route('/api/login', (route) => route.fulfill({ json: { email: owner } }))
        await page.getByLabel('Email').fill(owner)
        await page.getByLabel('Password', { exact: true }).fill('example password')
        await page.getByRole('button', { name: 'Sign in' }).click()
        await expect(profile).toHaveAttribute('aria-expanded', 'false')
        await expect(page.getByText('Project restored.')).toHaveCount(0)
        return
      }
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
      gate.resolve(undefined)
      await expect(profile).toHaveAttribute('aria-expanded', 'false')
      if (!toast) await expect(draft).toHaveValue('Private draft')
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(page.getByRole('tooltip')).toHaveCount(0)
    })
  }
}
