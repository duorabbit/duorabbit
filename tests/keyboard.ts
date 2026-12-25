import type { Page } from '@playwright/test'

export async function resizeVisualViewport(page: Page, height: number, offsetTop = 0) {
  await page.evaluate(
    ({ height, offsetTop }) => {
      const viewport = window.visualViewport
      if (!viewport) throw new Error('Missing visual viewport')
      Object.defineProperties(viewport, {
        height: { value: height, configurable: true },
        offsetTop: { value: offsetTop, configurable: true },
      })
      viewport.dispatchEvent(new Event('resize'))
    },
    { height, offsetTop },
  )
}
