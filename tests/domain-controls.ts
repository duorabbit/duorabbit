import { setHidden } from './visibility'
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
  const motion = await group.evaluateHandle((el) => {
    const tags: string[] = []
    const heights = new Set([el.clientHeight])
    new ResizeObserver(() => {
      if (el.clientHeight) heights.add(el.clientHeight)
    }).observe(el)
    el.addEventListener('animationstart', (event) => {
      if (event.target instanceof HTMLButtonElement) tags.push(event.target.textContent.trim())
    })
    return { tags, heights, el }
  })
  async function checkResize() {
    await settle()
    // An animated resize passes through heights between the two endpoints.
    const intermediate = await motion.evaluate(({ heights, el }) => {
      const changedGradually = heights.size > 2
      heights.clear()
      heights.add(el.clientHeight)
      return changedGradually
    })
    expect(intermediate).toBe(!reduced)
  }
  await group.getByText('Restrict to specific domains').click()
  await expect(restrict).toBeChecked()
  await expect(input).toBeVisible()
  await checkResize()
  await restrict.press('ArrowUp')
  await expect(all).toBeFocused()
  await expect(input).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Add domains')).not.toBeFocused()
  await checkResize()
  await all.press('ArrowDown')
  await expect(restrict).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(input).toBeFocused()
  await checkResize()
  await input.fill('shop.org')
  await input.press('Enter')
  await expect(group.getByRole('button', { name: 'Remove shop.org' })).toBeVisible()
  await input.fill('draft.org')
  await settle()
  const expected = reduced ? [] : ['shop.org']
  expect(await motion.evaluate(({ tags }) => tags)).toEqual(expected)
  await motion.evaluate(({ heights }) => {
    heights.clear()
  })
  const resumed = page.waitForResponse('**/api/me')
  await setHidden(page, true)
  await setHidden(page, false)
  await resumed
  await expect(input).toHaveValue('draft.org')
  await expect(group.getByRole('button', { name: 'Remove shop.org' })).toBeVisible()
  await settle()
  expect(await motion.evaluate(({ tags }) => tags)).toEqual(expected)
  expect(await motion.evaluate(({ heights }) => heights.size)).toBeLessThanOrEqual(1)
  await input.clear()
  await input.press('Backspace')
  await expect(input).toBeFocused()
  await expect(restrict).toBeChecked()
  await expect(group.getByRole('button')).toHaveCount(0)
}
