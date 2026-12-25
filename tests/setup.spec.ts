import { mockTrackingHistory } from './tracking-history'
import { exerciseDomains } from './domain-controls'
import { watchZoneMotion } from './zone-motion'
import { serveAccountPage } from './account-page'
import { expect, test, type Page } from '@playwright/test'

test.beforeEach(mockTrackingHistory)

const email = 'owner@example.org'
const password = '  dusk Mars 7!  '
test.use({ locale: 'uk-UA', timezoneId: 'Europe/Paris' })

async function fill(page: Page) {
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
}

async function watchSetupMotion(page: Page) {
  const movements: string[] = []
  await page.exposeFunction('recordMovement', (label: string) => movements.push(label))
  await page.addInitScript(() => {
    const record = (
      window as Window & typeof globalThis & { recordMovement: (label: string) => void }
    ).recordMovement
    document.addEventListener('animationstart', (event) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('[role="group"]')) record('progress')
      const title = target.querySelector('h1')?.textContent
      if (title) record(title)
    })
  })
  return movements
}

test('setup preserves spaces and waits for a fresh session before opening Projects', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'no-preference' })
  const movements = await watchSetupMotion(page)
  const posts: unknown[] = []
  await page.route('/api/setup', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: { needed: posts.length === 0 } })
    posts.push(route.request().postDataJSON())
    return route.fulfill({ status: 201, json: { email } })
  })
  const confirmation = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await confirmation.promise
    await route.fulfill({ json: { email } })
  })
  let projectWrites = 0
  await page.route('/api/projects', (route) => {
    if (route.request().method() === 'POST') projectWrites++
    return route.fulfill({ json: [] })
  })
  await fill(page)
  await page.getByRole('button', { name: 'Show password' }).click()
  const field = page.getByLabel('Password', { exact: true })
  await expect(field).toHaveAttribute('type', 'text')
  await expect(field).toHaveAttribute('autocomplete', 'new-password')
  await page.evaluate(() => document.fonts.ready)
  const steps = page.getByRole('group', { name: 'First setup' })
  const logo = page.getByText('duoRabbit', { exact: true }).filter({ visible: true })
  const sample = page.getByText('Live now')
  const positions = () => Promise.all([logo, sample, steps].map((item) => item.boundingBox()))
  const initial = await positions()
  const emailBox = await page.getByLabel('Email').boundingBox()
  const checking = page.waitForRequest('**/api/me')
  await field.press('Enter')
  await checking
  const projects = page.getByRole('heading', { name: 'Create your first project' })
  await expect(projects).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Account created' })).toBeVisible()
  expect(await positions()).toEqual(initial)
  await expect(field).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText('Checking your session…')
  confirmation.resolve(undefined)
  await expect(projects).toBeFocused()
  expect(await positions()).toEqual(initial)
  await expect(page.getByText('You can change these settings later.')).toBeVisible()
  await expect.poll(() => movements).toContain('Account created')
  await expect.poll(() => movements).toContain('Create your first project')
  await expect.poll(() => movements).toContain('progress')
  await expect
    .poll(async () => (await page.getByLabel('Project name').boundingBox())?.x)
    .toBe(emailBox?.x)
  const name = await page.getByLabel('Project name').boundingBox()
  expect(name?.x).toBe(emailBox?.x)
  expect(name?.width).toBe(emailBox?.width)
  await expect(page.getByText('Account created', { exact: true })).toHaveCount(0)
  const firstRun = [...movements]
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Project name')).toBeFocused()
  await page.getByLabel('Project name').fill('Draft')
  const resumed = page.waitForResponse('**/api/me')
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  )
  await resumed
  await expect(page.getByLabel('Project name')).toHaveValue('Draft')
  await page.getByLabel('Project name').clear()
  expect(movements).toEqual(firstRun)
  const create = await page.getByRole('button', { name: 'Create project' }).boundingBox()
  const skip = await page.getByRole('button', { name: 'Skip for now' }).boundingBox()
  if (!create || !skip) throw new Error('Project actions are hidden')
  expect(create.width).toBe(name?.width)
  expect(skip.y).toBeGreaterThan(create.y + create.height)
  await expect(page.getByRole('group', { name: 'First setup' })).toContainText('Completed')
  expect(posts).toEqual([{ email, password }])
  await expect(page).toHaveURL('/projects/new')
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(page).toHaveURL('/projects')
  expect(projectWrites).toBe(0)
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(page.getByRole('group', { name: 'First setup' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible()
})

test('server validation focuses the field and preserves the credentials in English', async ({
  page,
}) => {
  let code = ''
  await page.route('/api/setup', (route) =>
    route.fulfill(
      route.request().method() === 'GET'
        ? { json: { needed: true } }
        : { status: 400, json: { code } },
    ),
  )
  await fill(page)
  const rule = 'Use 8–128 printable ASCII characters, including spaces.'
  for (const [failure, label, message] of [
    ['invalid_email', 'Email address', 'Enter a valid email address.'],
    ['invalid_password', 'Password', rule],
    ['weak_password', 'Password', 'Choose a stronger password.'],
  ] as const) {
    code = failure
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('alert')).toHaveText(message)
    const field = page.getByLabel(label, { exact: true })
    await expect(field).toBeFocused()
    await expect(field).toHaveAccessibleDescription(
      failure === 'weak_password' ? rule + ' ' + message : message,
    )
    await expect(page.getByLabel('Email')).toHaveValue(email)
    await expect(page.getByLabel('Password', { exact: true })).toHaveValue(password)
  }
})

for (const status of [401, 503, 0]) {
  test(`setup checks the session alone after confirmation fails with ${String(status)}`, async ({
    page,
  }) => {
    const requests: string[] = []
    await page.route('/api/**', (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      requests.push(request.method() + ' ' + path)
      if (path === '/api/setup')
        return route.fulfill(
          request.method() === 'GET'
            ? { json: { needed: true } }
            : { status: 201, json: { email } },
        )
      if (path === '/api/me') return route.fulfill({ json: { email } })
      return route.fulfill({ json: [] })
    })
    await page.route(
      '/api/me',
      (route) => {
        requests.push('GET /api/me')
        return status ? route.fulfill({ status, json: { code: 'unauthenticated' } }) : route.abort()
      },
      { times: 1 },
    )
    await fill(page)
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Projects' })).toBeHidden()
    await expect(page.getByRole('button', { name: 'Create account' })).toBeHidden()
    if (status === 401) {
      await expect(page.getByRole('alert')).toContainText(/owner account.*created.*HTTPS.*cookies/i)
      await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
    } else {
      await page.getByRole('button', { name: 'Try again' }).click()
      await expect(page.getByRole('heading', { name: 'Create your first project' })).toBeVisible()
    }
    expect(requests.filter((item) => !item.includes('projects'))).toEqual([
      'GET /api/setup',
      'POST /api/setup',
      'GET /api/me',
      ...(status === 401 ? [] : ['GET /api/me']),
    ])
  })
}

test('a second tab learns that setup already finished and checks the shared session', async ({
  page,
  context,
}) => {
  const other = await context.newPage()
  let visits = 0
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame() && new URL(frame.url()).pathname === '/projects/new') visits++
  })
  let posts = 0
  await context.route('/api/setup', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { needed: !posts } })
    posts++
    return route.fulfill(
      posts === 1
        ? { status: 201, json: { email } }
        : { status: 409, json: { code: 'already_set_up' } },
    )
  })
  await context.route('/api/me', (route) => route.fulfill({ json: { email } }))
  await context.route('/api/projects', (route) => route.fulfill({ json: [] }))
  await fill(page)
  await fill(other)
  // Submit before the first tab can announce the confirmed session.
  const release = Promise.withResolvers<undefined>()
  await page.route(
    '/api/me',
    async (route) => {
      await release.promise
      await route.fulfill({ json: { email } })
    },
    { times: 1 },
  )
  const checking = page.waitForRequest('**/api/me')
  await page.getByRole('button', { name: 'Create account' }).click()
  await checking
  const shared = other.waitForRequest('**/api/me')
  await other.getByRole('button', { name: 'Create account' }).click()
  await shared
  const projects = other.getByRole('heading', { name: 'Projects', exact: true })
  const notice = other.getByRole('alert')
  await expect(projects).toBeVisible()
  await expect(notice).toContainText('already set up in another tab')
  await expect(page.getByRole('heading', { name: 'Account created' })).toBeVisible()
  const rechecked = other.waitForResponse('**/api/me')
  release.resolve(undefined)
  await expect(page.getByRole('heading', { name: 'Create your first project' })).toBeVisible()
  await rechecked
  await expect(projects).toBeVisible()
  await expect(notice).toContainText('already set up in another tab')
  expect(visits).toBe(1)
  expect(posts).toBe(2)
})

test('a lost setup response triggers a read before another attempt', async ({ page }) => {
  const requests: string[] = []
  const release = Promise.withResolvers<undefined>()
  await page.route('/api/setup', async (route) => {
    const method = route.request().method()
    requests.push(method)
    if (method === 'POST') {
      await release.promise
      await route.abort()
    } else await route.fulfill({ json: { needed: true } })
  })
  await fill(page)
  const create = page.getByRole('button', { name: 'Create account' })
  await create.click()
  await expect(create).toBeDisabled()
  await page.keyboard.press('Enter')
  release.resolve(undefined)
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(page.getByRole('alert')).toBeFocused()
  await expect(create).toBeEnabled()
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(password)
  expect(requests).toEqual(['GET', 'POST', 'GET'])
})

test('setup warns before typing on remote HTTP only', async ({ page, baseURL }) => {
  await serveAccountPage(page, baseURL, 'setup')
  for (const origin of [
    'http://example.test',
    'https://example.test',
    'http://localhost',
    'http://127.1.2.3',
    'http://[::1]',
  ]) {
    await page.goto(origin, { waitUntil: 'networkidle' })
    await expect(page.getByLabel('Email')).toBeVisible()
    await expect(page.getByText(/HTTPS.*cookie/i)).toHaveCount(
      origin === 'http://example.test' ? 1 : 0,
    )
  }
})

test('setup has one logo and one focused error ring at every width', async ({ page }) => {
  await page.route('/api/setup', (route) =>
    route.fulfill(
      route.request().method() === 'GET'
        ? { json: { needed: true } }
        : { status: 400, json: { code: 'invalid_email' } },
    ),
  )
  await page.goto('/')
  const field = page.getByLabel('Email')
  await field.fill('x'.repeat(200))
  await field.press('Enter')
  await expect(page.getByRole('alert')).toHaveText('Enter a valid email address.')
  for (const width of [320, 390, 768, 1440]) {
    await page.setViewportSize({ width, height: 640 })
    const dark = width === 320 || width === 768
    await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' })
    const logo = page.getByText('duoRabbit', { exact: true }).filter({ visible: true })
    await expect(logo).toHaveCount(1)
    await expect(logo).toBeVisible()
    await expect(field).toBeFocused()
    await field.scrollIntoViewIfNeeded()
    const bounds = await field.boundingBox()
    if (!bounds) throw new Error('Email field is hidden')
    // Sample across the left edge, away from the rounded corners and input text.
    const strip = await page.screenshot({
      animations: 'disabled',
      scale: 'css',
      clip: {
        x: Math.round(bounds.x) - 8,
        y: Math.round(bounds.y + bounds.height / 2),
        width: 16,
        height: 1,
      },
    })
    const colors = await page.evaluate(async (png) => {
      const image = new Image()
      image.src = 'data:image/png;base64,' + png
      await image.decode()
      const context = document.createElement('canvas').getContext('2d')
      if (!context) throw new Error('Canvas unavailable')
      context.drawImage(image, 0, 0)
      return Array.from({ length: image.width }, (_, x) =>
        Array.from(context.getImageData(x, 0, 1, 1).data.slice(0, 3)).join(','),
      )
    }, strip.toString('base64'))
    // A soft three-pixel ring surrounds a single solid error border.
    const red = dark ? '255,153,141' : '189,52,45'
    const ring = colors[5]
    expect(ring).not.toBe(colors[0])
    expect(ring).not.toBe(red)
    expect(colors.filter((color, i) => color !== colors[i - 1])).toEqual([
      colors[0],
      ring,
      red,
      colors[0],
    ])
    expect(colors.filter((color) => color === ring)).toHaveLength(3)
    expect(colors.filter((color) => color === red)).toHaveLength(1)
    await expect(page.getByRole('group', { name: 'First setup' })).toContainText(/Account.*Project/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    const box = await page.getByRole('button', { name: 'Show password' }).boundingBox()
    expect(box?.width).toBeGreaterThanOrEqual(44)
    expect(box?.height).toBeGreaterThanOrEqual(44)
  }
})

test('an interrupted confirmation explains what succeeded and offers only a session check', async ({
  page,
}) => {
  await page.route('/api/setup', (route) =>
    route.fulfill(
      route.request().method() === 'GET'
        ? { json: { needed: true } }
        : { status: 201, json: { email } },
    ),
  )
  await page.route('/api/me', (route) => route.abort())
  await fill(page)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect(page.getByRole('heading', { name: 'Account created' })).toBeVisible()
  await expect(page.getByRole('alert')).toBeFocused()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
})

test('a setup timeout recovers through fresh access checks without resubmitting', async ({
  page,
}) => {
  await page.clock.install()
  const methods: string[] = []
  await page.route('/api/setup', (route) => {
    const method = route.request().method()
    methods.push(method)
    if (method === 'POST') return
    if (methods.length === 3) return route.abort()
    return route.fulfill({ json: { needed: methods.length === 1 } })
  })
  await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
  await fill(page)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect.poll(() => methods).toEqual(['GET', 'POST'])
  await page.clock.fastForward(15000)
  await expect(page.getByRole('alert')).toBeFocused()
  await page.clock.fastForward(60000)
  expect(methods).toEqual(['GET', 'POST', 'GET'])
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByRole('heading', { name: 'Create your first project' })).toBeVisible()
  expect(methods).toEqual(['GET', 'POST', 'GET', 'GET'])
})

test('a setup timeout keeps the draft when the server still needs an owner', async ({ page }) => {
  await page.clock.install()
  let posts = 0
  await page.route('/api/setup', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { needed: true } })
    posts++
  })
  await fill(page)
  await page.getByRole('button', { name: 'Create account' }).click()
  await expect.poll(() => posts).toBe(1)
  await page.clock.fastForward(15000)
  await expect(page.getByRole('alert')).toHaveText('The request timed out.')
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue(password)
  expect(posts).toBe(1)
})

test('first project keeps one mobile logo and keyboard access to the profile and actions', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ colorScheme: 'light' })
  await page.route('/api/**', (route) => route.abort())
  await page.route('/api/setup', (route) =>
    route.fulfill(
      route.request().method() === 'GET'
        ? { json: { needed: true } }
        : { status: 201, json: { email } },
    ),
  )
  await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
  await fill(page)
  await page.evaluate(() => document.fonts.ready)
  const logo = page.getByText('duoRabbit', { exact: true }).filter({ visible: true })
  const steps = page.getByRole('group', { name: 'First setup' })
  const initial = [await logo.boundingBox(), await steps.boundingBox()]
  await page.getByRole('button', { name: 'Create account' }).press('Enter')
  const profile = page.getByRole('button', { name: 'Profile' })
  await expect(profile).toBeInViewport()
  await expect(logo).toHaveCount(1)
  expect([await logo.boundingBox(), await steps.boundingBox()]).toEqual(initial)
  await expect(page.getByText('Live now')).toBeHidden()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await profile.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('link', { name: 'Settings' })).toHaveAttribute(
    'href',
    '/settings/appearance',
  )
  await dialog.getByRole('button', { name: 'Theme System' }).press('Enter')
  const dark = dialog.getByRole('menuitemradio', { name: 'Graphite' })
  await dark.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Theme Graphite' })).toBeFocused()
  await dialog.getByRole('button', { name: 'Log out' }).press('Enter')
  await expect(page.getByRole('dialog', { name: 'Log out?' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(profile).toBeFocused()
  await page.getByLabel('Project name').focus()
  await page.setViewportSize({ width: 320, height: 240 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const create = page.getByRole('button', { name: 'Create project' })
  await create.focus()
  await expect(create).toBeInViewport()
  await page.keyboard.press('Tab')
  const skip = page.getByRole('button', { name: 'Skip for now' })
  await expect(skip).toBeFocused()
  await expect(skip).toBeInViewport()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/projects')
})

async function fillWithHistory(page: Page) {
  await fill(page)
  // Leave an older setup entry behind the one replaced on confirmation.
  await page.evaluate(() => {
    history.pushState(history.state, '', '/setup')
  })
}

test('a lost registration response opens the first project only once across history checks', async ({
  page,
}) => {
  const requests: string[] = []
  await page.route('/api/setup', (route) => {
    const method = route.request().method()
    requests.push(method)
    if (method === 'POST') return route.abort()
    return route.fulfill({ json: { needed: requests.length === 1 } })
  })
  await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
  await fillWithHistory(page)
  await page.getByRole('button', { name: 'Create account' }).click()
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await expect(page).toHaveURL('/projects')
  expect(requests).toEqual(['GET', 'POST', 'GET'])
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  await expect(page).toHaveURL('/projects')
})

async function firstProject(page: Page) {
  const writes: unknown[] = []
  let registered = false
  const project = {
    id: 'z3v5x2mq7tbz',
    name: 'Shop',
    description: '',
    allowed_domains: [],
    time_zone: 'UTC',
    has_picture: false,
  }
  await page.route('/api/**', (route) => route.abort())
  await page.route('/api/setup', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { needed: !registered } })
    registered = true
    return route.fulfill({ status: 201, json: { email } })
  })
  await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
  await page.route('/api/projects', (route) => {
    if (route.request().method() === 'GET')
      return route.fulfill({ json: writes.length ? [project] : [] })
    writes.push(route.request().postDataJSON())
    return route.fulfill({ status: 201, json: project })
  })
  await page.route('/api/projects/' + project.id, (route) => route.fulfill({ json: project }))
  await fillWithHistory(page)
  await page.getByRole('button', { name: 'Create account' }).press('Enter')
  await expect(page.getByRole('heading', { name: 'Create your first project' })).toBeVisible()
  return writes
}

test('the first project reveals and sends the selected time zone', async ({ page }) => {
  const writes = await firstProject(page)
  await page.getByLabel('Project name').fill('Shop')
  const zone = page.getByLabel('Time zone', { exact: true })
  const fades = await watchZoneMotion(zone)
  await zone.press('Enter')
  const search = page.getByRole('combobox', { name: 'Find a time zone' })
  await search.fill('Tokyo')
  await search.press('Enter')
  await expect(zone).toBeFocused()
  await expect(zone).toContainText('Asia/Tokyo')
  await expect(zone).toContainText('UTC+09:00')
  await expect.poll(fades).toBe(1)
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect.poll(() => writes).toEqual([expect.objectContaining({ time_zone: 'Asia/Tokyo' })])
})

for (const preference of ['system', 'Appearance']) {
  test(`first project opens without motion when reduced by ${preference}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await page.emulateMedia({
      colorScheme: 'light',
      reducedMotion: preference === 'system' ? 'reduce' : 'no-preference',
    })
    if (preference === 'Appearance') {
      await page.route('/api/**', (route) => route.abort())
      await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
      await page.route('/api/me', (route) => route.fulfill({ json: { email } }))
      await page.goto('/settings/appearance')
      await page.getByRole('radio', { name: 'On', exact: true }).press('Space')
    }
    const movements = await watchSetupMotion(page)
    await firstProject(page)
    await expect(page.getByRole('heading', { name: 'Create your first project' })).toBeFocused()
    await expect(page.getByText('Account created', { exact: true })).toHaveCount(0)
    await expect(page.getByRole('group', { name: 'First setup' })).toContainText('Completed')
    await page.keyboard.press('Tab')
    await expect(page.getByLabel('Project name')).toBeFocused()
    const zone = page.getByLabel('Time zone', { exact: true })
    const fades = await watchZoneMotion(zone)
    await zone.press('Enter')
    await page.getByRole('option', { name: /^UTC / }).click()
    await expect(zone).toBeFocused()
    await expect(zone).toContainText('UTC+00:00')
    if (preference === 'system') await page.emulateMedia({ reducedMotion: 'no-preference' })
    expect(await fades()).toBe(0)
    expect(movements).toEqual([])
    if (preference === 'system') await page.emulateMedia({ reducedMotion: 'reduce' })
    await exerciseDomains(page, true)
  })
}

for (const action of ['Discard', 'Create project']) {
  test(`Skip for now keeps the draft on Cancel and continues after ${action}`, async ({ page }) => {
    const writes = await firstProject(page)
    const name = page.getByLabel('Project name')
    await name.fill('Shop')
    await page.getByLabel('Allow all domains').check()
    const skip = page.getByRole('button', { name: 'Skip for now' })
    const dialog = page.getByRole('dialog')
    await skip.press('Enter')
    await dialog.getByRole('button', { name: 'Cancel' }).press('Enter')
    await expect(page).toHaveURL('/projects/new')
    await expect(name).toHaveValue('Shop')
    expect(writes).toHaveLength(0)
    await skip.click()
    await dialog.getByRole('button', { name: action }).click()
    await expect(page).toHaveURL('/projects')
    expect(writes).toHaveLength(action === 'Discard' ? 0 : 1)
  })
}

test('Appearance returns to the first draft and scroll position in the ordinary workspace', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 340 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const writes = await firstProject(page)
  const name = page.getByLabel('Project name')
  await name.fill('Shop')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  // Wait for the initial navigation to finish scrolling before moving down the form.
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0)
  await page.mouse.wheel(0, 120)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120)
  await page.getByRole('button', { name: 'Profile' }).click()
  await page.getByRole('link', { name: 'Settings', exact: true }).press('Enter')
  const release = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await release.promise
    await route.fulfill({ json: { email } })
  })
  await page.getByRole('button', { name: 'Close', exact: true }).press('Enter')
  await expect(page.getByRole('status')).toHaveText('Loading…')
  await expect(page).toHaveURL('/projects/new')
  // Let history restore scroll while the session check still hides the draft.
  await page.evaluate(async () => {
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
  })
  release.resolve(undefined)
  await expect(page).toHaveURL('/projects/new')
  await expect(name).toHaveValue('Shop')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'First setup' })).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(120)
  expect(writes).toHaveLength(0)
})

test('creating replaces the first form and an older setup entry returns to settings', async ({
  page,
}) => {
  const writes = await firstProject(page)
  await page.getByLabel('Project name').fill('Shop')
  await expect(page.getByLabel('Allow all domains')).toBeChecked()
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByText('Project created', { exact: true })).toBeVisible()
  await expect(page).toHaveURL('/projects/z3v5x2mq7tbz/settings')
  const check = page.waitForRequest('**/api/me')
  await page.goBack()
  await check
  await expect(page.getByRole('heading', { name: 'Project settings' })).toBeVisible()
  await expect(page).toHaveURL('/projects/z3v5x2mq7tbz/settings')
  await expect(page.getByText('Project created', { exact: true })).toHaveCount(0)
  expect(writes).toEqual([
    { name: 'Shop', description: '', allowed_domains: [], time_zone: 'Europe/Paris' },
  ])
})

test('a rejected creation from Skip for now keeps the first draft', async ({ page }) => {
  await firstProject(page)
  let attempts = 0
  await page.route('/api/projects', (route) => {
    if (route.request().method() === 'GET') return route.fallback()
    attempts++
    return route.fulfill({ status: 400, json: { code: 'invalid_name' } })
  })
  const name = page.getByLabel('Project name')
  await name.fill('Shop')
  await page.getByLabel('Allow all domains').check()
  await page.getByRole('button', { name: 'Skip for now' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Create project' }).click()
  await expect(name).toBeFocused()
  await expect(name).toHaveValue('Shop')
  await expect(page).toHaveURL('/projects/new')
  await expect(page.getByRole('button', { name: 'Skip for now' })).toBeVisible()
  expect(attempts).toBe(1)
})

test('reload ends first creation', async ({ page }) => {
  const writes = await firstProject(page)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible()
  expect(writes).toHaveLength(0)
})

test('sign-out from the first project requires confirmation', async ({ page }) => {
  const writes = await firstProject(page)
  let logouts = 0
  await page.route('/api/logout', (route) => {
    logouts++
    return route.fulfill({ status: 204 })
  })
  await page.getByRole('button', { name: 'Profile' }).click()
  const logout = page.getByRole('button', { name: 'Log out' })
  await logout.click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  expect(logouts).toBe(0)
  await page.getByRole('button', { name: 'Profile' }).click()
  await logout.click()
  await logout.click()
  await expect(page).toHaveURL('/login')
  expect(logouts).toBe(1)
  expect(writes).toHaveLength(0)
})

test('session loss discards the first draft even when the same owner signs in again', async ({
  page,
}) => {
  const writes = await firstProject(page)
  const name = page.getByLabel('Project name')
  await name.fill('Private draft')
  await page.route(
    '/api/me',
    (route) => route.fulfill({ status: 401, json: { code: 'unauthenticated' } }),
    { times: 1 },
  )
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  )
  await expect(page).toHaveURL('/login')
  await page.route('/api/login', (route) => route.fulfill({ json: { email } }))
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByLabel('Password', { exact: true }).press('Enter')
  await page.getByRole('button', { name: 'New project' }).click()
  await expect(name).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
  expect(writes).toHaveLength(0)
})

test('domain controls in setup', async ({ page }) => {
  await firstProject(page)
  await exerciseDomains(page)
})

test('first project opens the profile below the avatar and Theme on the left', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 560 })
  await firstProject(page)
  const trigger = page.getByRole('button', { name: 'Profile' })
  await trigger.press('Space')
  const panel = page.getByRole('dialog', { name: 'Profile' })
  await expect
    .poll(async () => {
      const a = await trigger.boundingBox()
      const b = await panel.boundingBox()
      return a && b && [Math.round(b.y - a.y - a.height), Math.round(b.x + b.width - a.x - a.width)]
    })
    .toEqual([8, 0])
  const theme = panel.getByRole('button', { name: 'Theme System' })
  await theme.hover()
  const options = page.getByRole('menu', { name: 'Theme' })
  await expect(options).toBeVisible()
  const rect = await panel.boundingBox()
  const sub = await options.boundingBox()
  expect(sub && rect && sub.x + sub.width < rect.x).toBe(true)
  if (!sub) throw new Error('Missing theme menu')
  await page.mouse.move(sub.x + 40, sub.y + 30, { steps: 12 })
  await expect(options).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(theme).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(trigger).toBeFocused()
})
