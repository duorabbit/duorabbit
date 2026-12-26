import { expect, type Locator, type Page } from '@playwright/test'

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

export async function expectInitialSettingsFocus(dialog: Locator) {
  const close = dialog.getByRole('button', { name: 'Close', exact: true })
  await expect(close).toBeFocused()
  await dialog.evaluate(async (el) => {
    await Promise.all(el.getAnimations().map((animation) => animation.finished))
  })
  await expect(dialog.page().getByRole('tooltip')).toHaveCount(0)
  await expect(dialog.page().getByText('Close', { exact: true })).toHaveCount(0)
  return close
}
