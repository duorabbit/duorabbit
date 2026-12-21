import { expect, type Page } from '@playwright/test'

export async function exerciseDomains(page: Page, reduced = false) {
  const group = page.getByRole('group', { name: 'Allowed domains' })
  const all = group.getByRole('radio', { name: 'Allow all domains' })
  const restrict = group.getByRole('radio', { name: 'Restrict to specific domains' })
  const input = group.getByRole('textbox', { name: 'Add domains' })
  async function settle() {
    await group.evaluate(async (el) => {
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
      await Promise.all(el.getAnimations({ subtree: true }).map((animation) => animation.finished))
    })
  }
  await settle()
  const movements: string[] = []
  await page.exposeFunction('recordDomainMotion', (event: string) => movements.push(event))
  await group.evaluate((el) => {
    const record = (
      window as Window & typeof globalThis & { recordDomainMotion: (event: string) => void }
    ).recordDomainMotion
    el.addEventListener('transitionrun', (event) => {
      if (event instanceof TransitionEvent && event.propertyName === 'grid-template-rows')
        record('resize')
    })
    el.addEventListener('animationstart', (event) => {
      if (event.target instanceof HTMLButtonElement) record(event.target.textContent.trim())
    })
  })
  await group.getByText('Restrict to specific domains').click()
  await expect(restrict).toBeChecked()
  await expect(input).toBeVisible()
  await settle()
  await restrict.press('ArrowUp')
  await expect(all).toBeFocused()
  await expect(input).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Add domains')).not.toBeFocused()
  await settle()
  await all.press('ArrowDown')
  await expect(restrict).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(input).toBeFocused()
  await input.fill('shop.org')
  await input.press('Enter')
  await expect(group.getByRole('button', { name: 'Remove shop.org' })).toBeVisible()
  await input.fill('draft.org')
  await settle()
  const expected = reduced ? [] : ['resize', 'resize', 'resize', 'shop.org']
  expect(movements).toEqual(expected)
  const resumed = page.waitForResponse('**/api/me')
  for (const hidden of [true, false]) {
    await page.evaluate((value) => {
      Object.defineProperty(document, 'hidden', { configurable: true, value })
      document.dispatchEvent(new Event('visibilitychange'))
    }, hidden)
  }
  await resumed
  await expect(input).toHaveValue('draft.org')
  await expect(group.getByRole('button', { name: 'Remove shop.org' })).toBeVisible()
  await settle()
  expect(movements).toEqual(expected)
  await input.clear()
  await input.press('Backspace')
  await expect(input).toBeFocused()
  await expect(restrict).toBeChecked()
  await expect(group.getByRole('button')).toHaveCount(0)
}
