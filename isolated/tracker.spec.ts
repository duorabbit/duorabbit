import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, type Page, type Request } from '@playwright/test'
import { asVisitor, traces } from '../tests/site'
import { test as server } from './server'

interface Site {
  origin: string
  project: string
  pageviews: () => Promise<number>
}

// A project on the disposable server and a site of another origin that embeds the tracker for it.
const test = server.extend<{ domains: string[]; site: Site }>({
  domains: [[], { option: true }],
  site: async ({ baseURL, playwright, domains }, use) => {
    // Its own cookies: a session in the browser would be a trace of the tracker.
    const api = await playwright.request.newContext({ baseURL })
    try {
      const owner = { email: 'owner@example.com', password: 'vivid birch spindle lunar otter' }
      expect((await api.post('/api/setup', { data: owner })).status()).toBe(201)
      const created = await api.post('/api/projects', {
        data: { name: 'Shop', description: '', time_zone: 'UTC', allowed_domains: domains },
      })
      expect(created.status()).toBe(201)
      const { id } = (await created.json()) as { id: string }
      const tag = `<script defer src="${baseURL ?? ''}/script.js" data-project="${id}" referrerpolicy="no-referrer"></script>`
      // A real server and not page.route: Chromium keeps a substituted page away from local addresses.
      const site = createServer(({ url }, response) => {
        response.setHeader('Content-Type', 'text/html')
        response.end(`<!doctype html><title>A site</title>${url === '/untracked' ? '' : tag}`)
      })
      await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
      try {
        await use({
          origin: `http://127.0.0.1:${String((site.address() as AddressInfo).port)}`,
          project: id,
          // The project counts days in UTC, and one can end during the test.
          pageviews: async () => {
            const day = (offset: number) =>
              new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
            const stats = await api.get(`/api/projects/${id}/stats?from=${day(-1)}&to=${day(0)}`)
            const days = (await stats.json()) as { pageviews: number }[]
            return days.reduce((sum, { pageviews }) => sum + pageviews, 0)
          },
        })
      } finally {
        site.close()
        site.closeAllConnections()
      }
    } finally {
      await api.dispose()
    }
  },
})

// Chromium without a window calls itself HeadlessChrome, and the server does not count that.
// Playwright turns off the cache of pages for Back, which every browser has, and the shell that it runs
// without a window restores nothing from it.
test.use({
  channel: 'chromium',
  launchOptions: { ignoreDefaultArgs: ['--disable-back-forward-cache'] },
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
})

// The requests of events, and what the page reports besides the browser's own lines about them.
const watch = (page: Page, baseURL?: string) => {
  const endpoint = `${baseURL ?? ''}/api/event`
  const events: Request[] = []
  const errors: string[] = []
  page.on('request', (request) => {
    if (request.url() === endpoint) events.push(request)
  })
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.location().url !== endpoint) errors.push(message.text())
  })
  return { events, errors }
}

test('a page of another site sends one view with its referrer', async ({ page, baseURL, site }) => {
  await asVisitor(page)
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/`, { referer: 'http://example.com/' })

  await expect.poll(() => events.length).toBe(1)
  const [event] = events
  expect(event?.method()).toBe('POST')
  expect(event?.headers()['content-type']).toMatch(/^text\/plain\b/)
  expect(event?.postDataJSON()).toEqual({
    project: site.project,
    url: `${site.origin}/`,
    referrer: 'http://example.com/',
  })
  expect((await event?.response())?.status()).toBe(202)
  await expect.poll(site.pageviews).toBe(1)
  expect(events).toHaveLength(1)
  expect(errors).toEqual([])
})

test('a referrer with a long query still counts, without its query and fragment', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/`, {
    referer: `http://example.com/search?q=${'x'.repeat(2100)}#results`,
  })

  await expect.poll(() => events.length).toBe(1)
  expect(events[0]?.postDataJSON()).toMatchObject({ referrer: 'http://example.com/search' })
  await expect.poll(site.pageviews).toBe(1)
  expect(errors).toEqual([])
})

test('a view keeps only the utm parameters of its address, and no Referer tells the rest', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/shoes?email=someone%40example.com&utm_source=x#top`)

  await expect.poll(() => events.length).toBe(1)
  expect(events[0]?.postDataJSON()).toMatchObject({ url: `${site.origin}/shoes?utm_source=x` })
  expect(await events[0]?.headerValue('referer')).toBeNull()
  expect(errors).toEqual([])
})

test('a new path is a view, other changes of the address are not, and no trace stays', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  await page.goto(`${site.origin}/untracked`)
  const before = await traces(page)
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/`)
  await expect.poll(() => events.length).toBe(1)

  await page.evaluate(() => {
    history.pushState(null, '', '/shoes')
  })
  await expect.poll(() => events.length).toBe(2)
  await page.evaluate(() => {
    history.replaceState(null, '', '/shoes?size=42')
    location.hash = 'top'
  })
  await page.goBack()
  await page.goBack()
  await expect.poll(() => events.length).toBe(3)
  expect(events.map((event) => event.postDataJSON() as unknown)).toEqual([
    { project: site.project, url: `${site.origin}/`, referrer: '' },
    { project: site.project, url: `${site.origin}/shoes` },
    { project: site.project, url: `${site.origin}/` },
  ])
  expect(
    await Promise.all(events.map(async (event) => (await event.response())?.status())),
  ).toEqual([202, 202, 202])
  await expect.poll(site.pageviews).toBe(3)
  expect(await traces(page)).toEqual(before)
  expect(errors).toEqual([])
})

test('a page that Back restores from the cache of the browser is a view again', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/shoes`)
  await expect.poll(() => events.length).toBe(1)
  await page.evaluate(() => {
    Object.assign(window, { restored: true })
  })
  await page.goto(`${site.origin}/hats`)
  await expect.poll(() => events.length).toBe(2)

  // page.goBack waits for a load, and a page from the cache does not load.
  await page.evaluate(() => {
    history.back()
  })
  await page.waitForURL(`${site.origin}/shoes`, { waitUntil: 'commit' })
  // Only a page from the cache keeps what was put into it before it was left.
  expect(await page.evaluate(() => 'restored' in window)).toBe(true)
  await expect.poll(() => events.length).toBe(3)
  expect(events[2]?.postDataJSON()).toEqual({ project: site.project, url: `${site.origin}/shoes` })
  await expect.poll(site.pageviews).toBe(3)
  expect(errors).toEqual([])
})

test('a page that the browser renders in advance is a view only when the visitor opens it', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  // Chromium renders nothing in advance for a browser that DevTools drives, so the page acts it out.
  await page.addInitScript(() => {
    let prerendering = true
    Object.defineProperty(Document.prototype, 'prerendering', { get: () => prerendering })
    Object.assign(window, {
      activate: () => {
        prerendering = false
        document.dispatchEvent(new Event('prerenderingchange'))
      },
    })
  })
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/`, { waitUntil: 'networkidle' })
  // A router can change the address before anyone sees the page.
  await page.evaluate(() => {
    history.replaceState(null, '', '/shoes')
  })
  expect(events).toHaveLength(0)

  await page.evaluate(() => {
    ;(window as unknown as { activate: () => void }).activate()
  })
  await expect.poll(() => events.length).toBe(1)
  expect(events[0]?.postDataJSON()).toEqual({
    project: site.project,
    url: `${site.origin}/shoes`,
    referrer: '',
  })
  await expect.poll(site.pageviews).toBe(1)
  expect(errors).toEqual([])
})

test('an automated browser and a visitor who opted out send nothing', async ({
  page,
  baseURL,
  site,
}) => {
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/`, { waitUntil: 'networkidle' })
  await asVisitor(page)
  await page.evaluate(() => {
    localStorage.setItem('duorabbit_ignore', 'true')
  })
  await page.reload({ waitUntil: 'networkidle' })
  expect(events.map((event) => event.postDataJSON() as unknown)).toEqual([])
  expect(errors).toEqual([])
})

test('a browser that keeps storage from the page still sends a view', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('The page has no storage.', 'SecurityError')
      },
    })
  })
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/`)

  await expect.poll(() => events.length).toBe(1)
  expect(errors).toEqual([])
})

test.describe('a site outside the allowed domains', () => {
  test.use({ domains: ['example.com'] })

  test('sees the refusal in the network, and neither it nor a failed request breaks the page', async ({
    page,
    baseURL,
    site,
  }) => {
    await asVisitor(page)
    const { events, errors } = watch(page, baseURL)
    await page.goto(`${site.origin}/`)
    await expect.poll(() => events.length).toBe(1)
    expect((await events[0]?.response())?.status()).toBe(403)

    await page.route(`${baseURL ?? ''}/api/event`, (route) => route.abort())
    await page.reload()
    await expect.poll(() => events.length).toBe(2)
    expect(await events[1]?.response()).toBeNull()
    // The page reports an uncaught rejection before it answers this.
    await page.evaluate(() => undefined)
    expect(errors).toEqual([])
  })
})
