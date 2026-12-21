import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, type Request } from '@playwright/test'
import { asVisitor, traces } from './site'

test('a page of another origin embeds the tracker without a project, and it leaves no trace', async ({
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

  try {
    // Only the missing project keeps the tracker silent.
    await asVisitor(page)
    await page.goto(`${origin}/`)
    const before = await traces(page)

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
    expect(script?.headers().etag).toBeUndefined()
    expect(await script?.text()).toMatch(/^\/\*![^*]*\bMIT\b[^*]*\*\//)
    expect(errors).toEqual([])
    expect(await traces(page)).toEqual(before)
  } finally {
    site.close()
    site.closeAllConnections()
  }
})
