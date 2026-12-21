import { serveAccountPage } from './account-page'
import { expect, test, type Page } from '@playwright/test'

const email = 'owner@example.org'
const password = '  dusk Mars 7!  '
test.use({ locale: 'uk-UA' })

async function fill(page: Page) {
  await page.goto('/')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
}

test('setup preserves spaces and waits for a fresh session before opening Projects', async ({
  page,
}) => {
  const posts: unknown[] = []
  await page.route('/api/setup', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { needed: true } })
    posts.push(route.request().postDataJSON())
    return route.fulfill({ status: 201, json: { email } })
  })
  const confirmation = Promise.withResolvers<undefined>()
  await page.route('/api/me', async (route) => {
    await confirmation.promise
    await route.fulfill({ json: { email } })
  })
  await page.route('/api/projects', (route) => route.fulfill({ json: [] }))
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
  confirmation.resolve(undefined)
  await expect(projects).toBeVisible()
  expect(await positions()).toEqual(initial)
  await expect(page.getByText('You can change these settings later.')).toBeVisible()
  const name = await page.getByLabel('Project name').boundingBox()
  expect(name?.x).toBe(emailBox?.x)
  expect(name?.width).toBe(emailBox?.width)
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
  for (const [failure, label, message] of [
    ['invalid_email', 'Email address', 'Enter a valid email address.'],
    ['invalid_password', 'Password', 'Use 8–128 printable ASCII characters, including spaces.'],
    ['weak_password', 'Password', 'Choose a stronger password.'],
  ] as const) {
    code = failure
    await page.getByRole('button', { name: 'Create account' }).click()
    await expect(page.getByRole('alert')).toHaveText(message)
    const field = page.getByLabel(label, { exact: true })
    await expect(field).toBeFocused()
    await expect(field).toHaveAccessibleDescription(new RegExp(message))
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
  await other.getByRole('button', { name: 'Create account' }).click()
  for (const tab of [other, page]) {
    await expect(tab.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  }
  release.resolve(undefined)
  await expect(other.getByRole('alert')).toContainText('already set up')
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
    // The only change between the two flat backgrounds is one continuous red band.
    const red = dark ? '255,153,158' : '186,56,70'
    expect(colors.filter((color, i) => color !== colors[i - 1])).toEqual([
      colors[0],
      red,
      colors.at(-1),
    ])
    expect(colors.filter((color) => color === red).length).toBeGreaterThanOrEqual(2)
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
  await page.getByRole('button', { name: 'Create account' }).press('Enter')
  const profile = page.getByRole('button', { name: 'Profile' })
  await expect(profile).toBeInViewport()
  await expect(page.getByText('duoRabbit', { exact: true }).filter({ visible: true })).toHaveCount(
    1,
  )
  await expect(page.getByText('Live now')).toBeHidden()
  await expect(page.getByRole('navigation')).toHaveCount(0)
  await profile.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('link', { name: 'Appearance' })).toHaveAttribute(
    'href',
    '/settings/appearance',
  )
  const dark = dialog.getByRole('menuitemradio', { name: 'Dark' })
  await dark.press('Enter')
  await expect(dark).toBeChecked()
  await dialog.getByRole('button', { name: 'Sign out' }).press('Enter')
  await expect(page.getByRole('dialog', { name: 'Sign out?' })).toBeVisible()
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
