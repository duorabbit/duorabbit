import type { Page } from '@playwright/test'

// Playwright sets navigator.webdriver, and the tracker stays silent for an automated browser.
export const asVisitor = (page: Page) =>
  page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false })
  })

// What a script can leave behind in a page and in the browser.
export async function traces(page: Page) {
  const devtools = await page.context().newCDPSession(page)
  return {
    globals: [
      ...(await page.evaluate(() => Reflect.ownKeys(window).map(String))),
      // A const or a class at the top level of a script is global without being a property of window.
      ...(await devtools.send('Runtime.globalLexicalScopeNames')).names,
    ],
    storage: await page.context().storageState({ indexedDB: true, opfs: true }),
    // Storage state leaves these two out.
    more: await page.evaluate(async () => [
      ...Object.keys(sessionStorage),
      ...(await caches.keys()),
    ]),
  }
}
