import type { Page } from '@playwright/test'

export async function serveAccountPage(
  page: Page,
  baseURL: string | undefined,
  screen: 'setup' | 'login',
) {
  await page.route('**/*', async (route) => {
    if (route.request().method() !== 'GET') return route.abort()
    const { pathname, search } = new URL(route.request().url())
    if (pathname === '/api/setup') return route.fulfill({ json: { needed: screen === 'setup' } })
    if (pathname === '/api/me')
      return route.fulfill({ status: 401, json: { code: 'unauthenticated' } })
    const response = await route.fetch({ url: new URL(pathname + search, baseURL).href })
    await route.fulfill({ response })
  })
}
