import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { text } from 'node:stream/consumers'
import { expect, type Page, type Request } from '@playwright/test'
import { asVisitor, traces } from '../tests/site'
import { test as server } from './server'

interface Site {
  origin: string
  project: string
  pageviews: () => Promise<number>
}

// A project on the disposable server and a site of another origin that embeds the tracker for it.
const test = server.extend<{ domains: string[]; tracker: string; site: Site }>({
  domains: [[], { option: true }],
  // Where the site takes the script from, and so where the script sends the views.
  tracker: ({ baseURL }, use) => use(baseURL ?? ''),
  site: async ({ baseURL, playwright, domains, tracker }, use) => {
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
      const tag = `<script defer src="${tracker}/script.js" data-project="${id}" referrerpolicy="no-referrer"></script>`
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

interface Relay {
  origin: string
  bodies: string[]
  mode: 'pass' | 'fail' | 'hang'
}

// Playwright does not show a request that a page sends while it is being left, so here a server between the site
// and duoRabbit counts them.
const relayed = test.extend<{ relay: Relay }>({
  relay: async ({ baseURL, userAgent }, use) => {
    const relay: Relay = { origin: '', bodies: [], mode: 'pass' }
    const middle = createServer((request, response) => {
      void (async () => {
        const body = await text(request)
        if (request.method === 'POST') {
          relay.bodies.push(body)
          if (relay.mode === 'hang') return
          if (relay.mode === 'fail') {
            response.writeHead(503, { 'Access-Control-Allow-Origin': '*' }).end()
            return
          }
        }
        const answer = await fetch((baseURL ?? '') + (request.url ?? ''), {
          method: request.method ?? 'GET',
          headers: { 'User-Agent': userAgent ?? '' },
          body: body || null,
        })
        response
          .writeHead(answer.status, {
            'Content-Type': answer.headers.get('Content-Type') ?? '',
            'Access-Control-Allow-Origin': '*',
          })
          .end(await answer.text())
      })()
    })
    await new Promise<void>((resolve) => middle.listen(0, '127.0.0.1', resolve))
    relay.origin = `http://127.0.0.1:${String((middle.address() as AddressInfo).port)}`
    try {
      await use(relay)
    } finally {
      middle.close()
      middle.closeAllConnections()
    }
  },
  tracker: ({ relay }, use) => use(relay.origin),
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

// The time in the page stands still until the test moves it.
const stopClock = async (page: Page) => {
  const start = Date.now()
  await page.clock.install({ time: start })
  await page.clock.pauseAt(start + 1000)
  return start + 1000
}

// Waits until the page knows how its request ended, and so waits for the next attempt.
const ended = async (page: Page, request?: Request) => {
  await expect.poll(() => request?.failure() ?? request?.existingResponse()).toBeTruthy()
  await page.evaluate(() => undefined)
}

// A request of the test itself: what the script sent before it has been seen by now.
const nothingMore = (page: Page) =>
  page.evaluate(async () => {
    await fetch(location.href)
  })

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
    id: expect.any(String),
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
  const id = expect.any(String)
  expect(events.map((event) => event.postDataJSON() as unknown)).toEqual([
    { project: site.project, id, url: `${site.origin}/`, referrer: '' },
    { project: site.project, id, url: `${site.origin}/shoes` },
    { project: site.project, id, url: `${site.origin}/` },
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
  expect(events[2]?.postDataJSON()).toEqual({
    project: site.project,
    id: expect.any(String),
    url: `${site.origin}/shoes`,
  })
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
    id: expect.any(String),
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

for (const [name, taken] of [
  ['a view whose request was cut off', false],
  ['a view that the server took, but whose answer was lost,', true],
] as const) {
  test(`${name} is sent again after 3 seconds and counts once`, async ({ page, baseURL, site }) => {
    await asVisitor(page)
    await stopClock(page)
    const { events, errors } = watch(page, baseURL)
    await page.route(
      `${baseURL ?? ''}/api/event`,
      async (route) => {
        if (taken) await route.fetch()
        await route.abort()
      },
      { times: 1 },
    )
    await page.goto(`${site.origin}/`)
    await expect.poll(() => events.length).toBe(1)
    await ended(page, events[0])
    await expect.poll(site.pageviews).toBe(taken ? 1 : 0)

    await page.clock.fastForward(2999)
    await nothingMore(page)
    expect(events).toHaveLength(1)
    await page.clock.fastForward(1)
    await expect.poll(() => events.length).toBe(2)
    expect(events[1]?.postData()).toBe(events[0]?.postData())
    expect((await events[1]?.response())?.status()).toBe(202)

    // The server writes both at once, so a second copy that counted would make 3.
    await page.evaluate(() => {
      history.pushState(null, '', '/shoes')
    })
    await expect.poll(site.pageviews).toBe(2)
    expect(errors).toEqual([])
  })
}

test('a view that never arrives is sent 4 times, and neither the page nor the browser shows it', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  await stopClock(page)
  await page.goto(`${site.origin}/untracked`)
  const before = await traces(page)
  const { events, errors } = watch(page, baseURL)
  await page.route(`${baseURL ?? ''}/api/event`, (route) => route.abort())
  await page.goto(`${site.origin}/`)

  await expect.poll(() => events.length).toBe(1)
  for (const [sent, pause] of [3000, 10_000, 30_000].entries()) {
    await ended(page, events[sent])
    await page.clock.fastForward(pause - 1)
    await nothingMore(page)
    expect(events).toHaveLength(sent + 1)
    await page.clock.fastForward(1)
    await expect.poll(() => events.length).toBe(sent + 2)
  }
  await ended(page, events[3])
  await page.clock.fastForward(200_000)
  await nothingMore(page)
  expect(events).toHaveLength(4)
  expect(new Set(events.map((event) => event.postData())).size).toBe(1)
  expect(await traces(page)).toEqual(before)
  expect(errors).toEqual([])
})

for (const [status, requests] of [
  [500, 2],
  [503, 2],
  [403, 1],
  [404, 1],
] as const) {
  test(`a view that got ${String(status)} is ${requests > 1 ? '' : 'not '}sent again`, async ({
    page,
    baseURL,
    site,
  }) => {
    await asVisitor(page)
    await stopClock(page)
    const { events, errors } = watch(page, baseURL)
    await page.route(
      `${baseURL ?? ''}/api/event`,
      (route) => route.fulfill({ status, headers: { 'Access-Control-Allow-Origin': '*' } }),
      { times: 1 },
    )
    await page.goto(`${site.origin}/`)
    await expect.poll(() => events.length).toBe(1)
    await ended(page, events[0])
    await page.clock.fastForward(3000)
    await nothingMore(page)
    expect(events).toHaveLength(requests)
    expect(errors).toEqual([])
  })
}

test('a view is not sent again more than 5 minutes after it, also when the device slept', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  const start = await stopClock(page)
  const { events } = watch(page, baseURL)
  await page.route(`${baseURL ?? ''}/api/event`, (route) => route.abort())
  await page.goto(`${site.origin}/`)
  await expect.poll(() => events.length).toBe(1)
  await ended(page, events[0])

  // Only the date moves during a sleep: the timers and performance.now() stand still in some browsers.
  await page.clock.setSystemTime(start + 297_000)
  await page.clock.fastForward(3000)
  await expect.poll(() => events.length).toBe(2)
  await ended(page, events[1])
  await page.clock.fastForward(10_000)
  await nothingMore(page)
  expect(events).toHaveLength(2)
})

test('views of a single-page application are sent again each on its own', async ({
  page,
  baseURL,
  site,
}) => {
  await asVisitor(page)
  await stopClock(page)
  const { events, errors } = watch(page, baseURL)
  await page.goto(`${site.origin}/`)
  await expect.poll(() => events.length).toBe(1)
  for (const [index, [path, cutOff]] of (
    [
      ['/shoes', true],
      ['/hats', false],
      ['/bags', true],
    ] as const
  ).entries()) {
    if (cutOff) {
      await page.route(`${baseURL ?? ''}/api/event`, (route) => route.abort(), { times: 1 })
    }
    await page.evaluate((to) => {
      history.pushState(null, '', to)
    }, path)
    await expect.poll(() => events.length).toBe(index + 2)
    await ended(page, events[index + 1])
  }
  await page.clock.fastForward(3000)

  await expect.poll(() => events.length).toBe(6)
  expect(events[4]?.postData()).toBe(events[1]?.postData())
  expect(events[5]?.postData()).toBe(events[3]?.postData())
  const ids = events.map((event) => (event.postDataJSON() as { id: string }).id)
  expect(new Set(ids).size).toBe(4)
  await expect.poll(site.pageviews).toBe(4)
  expect(errors).toEqual([])
})

// A request of the test itself on the same way: one that the page sent while it was being left has arrived by now.
const relayIdle = (page: Page, relay: Relay) =>
  page.evaluate(async (url) => {
    await fetch(url)
  }, `${relay.origin}/script.js`)

relayed('leaving the page sends a view that waits at once', async ({ page, site, relay }) => {
  await asVisitor(page)
  await stopClock(page)
  const { events, errors } = watch(page, relay.origin)
  relay.mode = 'fail'
  await page.goto(`${site.origin}/`)
  await expect.poll(() => events.length).toBe(1)
  await ended(page, events[0])
  relay.mode = 'pass'
  await page.goto(`${site.origin}/untracked`)

  await expect.poll(() => relay.bodies.length).toBe(2)
  expect(relay.bodies[1]).toBe(relay.bodies[0])
  await expect.poll(site.pageviews).toBe(1)
  expect(errors).toEqual([])
})

relayed(
  'leaving the page does not send a view that the server took',
  async ({ page, site, relay }) => {
    await asVisitor(page)
    await stopClock(page)
    const { events } = watch(page, relay.origin)
    relay.mode = 'fail'
    await page.goto(`${site.origin}/`)
    await expect.poll(() => events.length).toBe(1)
    await ended(page, events[0])
    relay.mode = 'pass'
    await page.clock.fastForward(3000)
    await expect.poll(() => events.length).toBe(2)
    await ended(page, events[1])
    await page.evaluate(() => {
      history.pushState(null, '', '/shoes')
    })
    await expect.poll(() => events.length).toBe(3)
    await ended(page, events[2])
    await page.goto(`${site.origin}/untracked`)

    await relayIdle(page, relay)
    expect(relay.bodies).toHaveLength(3)
  },
)

for (const [name, mode, age] of [
  ['is still on its way', 'hang', 0],
  ['is older than 5 minutes', 'fail', 300_001],
] as const) {
  relayed(`leaving the page does not send a view that ${name}`, async ({ page, site, relay }) => {
    await asVisitor(page)
    const start = await stopClock(page)
    const { events } = watch(page, relay.origin)
    relay.mode = mode
    await page.goto(`${site.origin}/`)
    await expect.poll(() => relay.bodies.length).toBe(1)
    if (mode !== 'hang') await ended(page, events[0])
    await page.clock.setSystemTime(start + age)
    await page.goto(`${site.origin}/untracked`)

    await relayIdle(page, relay)
    expect(relay.bodies).toHaveLength(1)
  })
}

relayed(
  'a page that Back restores goes on with the attempts that are left',
  async ({ page, site, relay }) => {
    await asVisitor(page)
    await stopClock(page)
    const { events, errors } = watch(page, relay.origin)
    relay.mode = 'fail'
    await page.goto(`${site.origin}/`)
    await expect.poll(() => events.length).toBe(1)
    await ended(page, events[0])
    await page.goto(`${site.origin}/untracked`)
    await expect.poll(() => relay.bodies.length).toBe(2)
    relay.mode = 'pass'
    await page.evaluate(() => {
      history.back()
    })
    await page.waitForURL(`${site.origin}/`, { waitUntil: 'commit' })
    await expect.poll(() => relay.bodies.length).toBe(3)

    // Of the pauses 3, 10 and 30 seconds the attempt during the leave has used up the first.
    await page.clock.fastForward(9999)
    await nothingMore(page)
    expect(relay.bodies).toHaveLength(3)
    await page.clock.fastForward(1)
    await expect.poll(() => relay.bodies.length).toBe(4)
    expect(relay.bodies[1]).toBe(relay.bodies[0])
    expect(relay.bodies[2]).not.toBe(relay.bodies[0])
    expect(relay.bodies[3]).toBe(relay.bodies[0])
    await expect.poll(site.pageviews).toBe(2)
    expect(errors).toEqual([])
  },
)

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
