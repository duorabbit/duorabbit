import { build } from 'bun'
import { expect, test } from '@playwright/test'

test.use({ locale: 'uk-UA', viewport: { width: 320, height: 568 } })
test('long translations wrap and missing messages stay English', async ({ page }) => {
  await page.route('https://dashboard.test/**', (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === '/api/setup') return route.fulfill({ json: { needed: true } })
    const file = pathname === '/' ? '/index.html' : pathname
    return route.fulfill({ path: 'backend/internal/ui/dist/dashboard' + file })
  })
  await page.goto('https://dashboard.test/')
  await expect(page.getByLabel('Email')).toBeVisible()
  await page.evaluate(() => document.body.replaceChildren(document.createElement('main')))
  const { outputs } = await build({
    entrypoints: ['frontend/test/messages.mjs'],
    format: 'iife',
    minify: true,
  })
  await page.addScriptTag({ content: await outputs[0].text() })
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
    'Too many attempts. Try again in 21 seconds.',
    'Зачекайте 22 секунди.',
    'Зачекайте 11 секунд.',
    '١٢٨',
    '٠٦',
  ]) {
    await expect(page.getByText(text, { exact: true })).toBeVisible()
  }
})
