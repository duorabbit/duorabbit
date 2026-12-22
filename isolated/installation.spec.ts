import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect } from '@playwright/test'
import { asVisitor } from '../tests/site'
import { test } from './server'

test.use({
  timezoneId: 'UTC',
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36',
})

test('the copied tag verifies real pageviews from another origin and respects domain restrictions', async ({
  page,
  context,
  baseURL,
}) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await page.getByLabel('Email').fill('owner@example.org')
  await page.getByLabel('Password', { exact: true }).fill('vivid birch spindle lunar otter')
  await button('Create account').click()
  await page.getByLabel('Project name').fill('Shop')
  await button('Create project').click()
  await expect(page).toHaveURL(/\/projects\/[a-z2-7]{12}\/settings$/)
  const project = new URL(page.url()).pathname.split('/')[2] ?? ''
  await context.grantPermissions(['clipboard-write', 'clipboard-read'])
  await button('Copy script').click()
  await expect(page.getByText('Copied', { exact: true })).toBeVisible()
  const tag = await page.evaluate(() => navigator.clipboard.readText())
  await button('I’ve published the script').click()
  const ready = page.getByText(/Open your published site/)
  await expect(ready).toBeVisible()
  const visitor = await context.newPage()
  await asVisitor(visitor)
  const site = createServer((_, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end(`<!doctype html><title>Shop</title>${tag}`)
  })
  await new Promise<void>((resolve) => site.listen(0, '127.0.0.1', resolve))
  try {
    const origin = 'http://127.0.0.1:' + String((site.address() as AddressInfo).port)
    const visit = async (path: string) => {
      const start = Date.now()
      await visitor.goto(origin + path)
      await expect(page.getByText('Pageview received')).toBeVisible({ timeout: 10000 })
      await expect(page.getByText('127.0.0.1', { exact: true })).toBeVisible()
      const time = page.locator('time')
      await expect(time).toContainText('UTC')
      const received = Date.parse((await time.getAttribute('datetime')) ?? '')
      expect(received).toBeGreaterThanOrEqual(start)
      expect(received).toBeLessThanOrEqual(Date.now())
    }
    await visit('/first')
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10)
    const count = async () => {
      const stats = await page.request.get(
        `/api/projects/${project}/stats?from=${day(-1)}&to=${day(0)}`,
      )
      const days = (await stats.json()) as { pageviews: number }[]
      return days.reduce((sum, { pageviews }) => sum + pageviews, 0)
    }
    expect(await count()).toBe(1)
    await button('Continue to project').click()
    await expect(page.getByText('127.0.0.1', { exact: true })).toBeVisible()
    await expect(page.getByText('Start collecting pageviews')).toBeHidden()
    await button('Verify installation').click()
    await expect(ready).toBeVisible()
    await expect(page.getByText('Pageview received')).toBeHidden()
    await visit('/second')
    await button('Back to settings').click()
    await page.getByLabel('Restrict to specific domains').check()
    await page.getByLabel('Add domains').fill('example.org')
    await button('Save changes').click()
    await expect(button('Save changes')).toBeHidden()
    const refused = visitor.waitForResponse(`${baseURL ?? ''}/api/event`)
    await visitor.goto(origin + '/blocked')
    const response = await refused
    expect(response.status()).toBe(403)
    expect(await count()).toBe(2)
  } finally {
    site.close()
    site.closeAllConnections()
  }
})
