import { execFileSync } from 'node:child_process'
import { expect, test } from '@playwright/test'

test.use({ locale: 'uk-UA', viewport: { width: 320, height: 568 } })
test('long translations wrap and missing messages stay English', async ({ page }) => {
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: true } }))
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  // Bundle the incomplete catalog only for this browser, outside the dashboard build.
  await page.addScriptTag({
    content: execFileSync(
      'bun',
      ['build', 'frontend/test/messages.mjs', '--format=iife', '--minify'],
      { encoding: 'utf8' },
    ),
  })
  const message = page.getByText(
    'In the selected time zone Europe/Kyiv, you have successfully created your new analytics project called <b>$&</b>.',
    { exact: true },
  )
  await expect(message).toBeVisible()
  expect(
    await message.evaluate(
      (el) => el.getBoundingClientRect().height > parseFloat(getComputedStyle(el).lineHeight),
    ),
  ).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  for (const text of [
    'Use 8–128 printable ASCII characters, including spaces.',
    'Enter a valid email address.',
    'Too many attempts. Try again in 1 second.',
    'Too many attempts. Try again in 2 seconds.',
  ]) {
    await expect(page.getByText(text, { exact: true }).last()).toBeVisible()
  }
})
