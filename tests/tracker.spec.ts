import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Request } from '@playwright/test'

test('a page of another origin embeds the tracker, and it leaves no trace', async ({
  page,
  baseURL,
}) => {
  const tracker = `${baseURL ?? ''}/script.js`
  // A real server and not page.route: Chromium keeps a substituted page away from local addresses.
  const site = createServer(({ url }, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end(
      `<!doctype html><title>A site</title>${url === '/tracked' ? `<script src="${tracker}"></script>` : ''}`,
    )
  })
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${String((site.address() as AddressInfo).port)}`

  const devtools = await page.context().newCDPSession(page)
  const globals = async () => [
    ...(await page.evaluate(() => Reflect.ownKeys(window).map(String))),
    // A const or a class at the top level of a script is global without being a property of window.
    ...(await devtools.send('Runtime.globalLexicalScopeNames')).names,
  ]

  try {
    await page.goto(`${origin}/`)
    const globalsWithoutTracker = await globals()

    const errors: string[] = []
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    page.on('pageerror', (error) => errors.push(error.message))
    const requests: Request[] = []
    page.on('request', (request) => requests.push(request))
    await page.goto(`${origin}/tracked`, { waitUntil: 'networkidle' })

    expect(requests.map((request) => request.url())).toEqual([`${origin}/tracked`, tracker])
    const script = await requests[1]?.response() // none if the browser blocked it
    expect(script?.status()).toBe(200)
    expect(script?.headers()['cache-control']).toBe('public, max-age=3600')
    expect(await script?.text()).toMatch(/^\/\*![^*]*\bMIT\b[^*]*\*\//)
    expect(errors).toEqual([])
    expect(await globals()).toEqual(globalsWithoutTracker)
    expect(await page.context().storageState({ indexedDB: true, opfs: true })).toEqual({
      cookies: [],
      origins: [],
    })
    expect(
      await page.evaluate(async () => [...Object.keys(sessionStorage), ...(await caches.keys())]),
    ).toEqual([])
  } finally {
    site.close()
    site.closeAllConnections()
  }
})
