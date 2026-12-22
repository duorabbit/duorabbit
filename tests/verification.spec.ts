import { setHidden } from './visibility'
import { expect, test } from '@playwright/test'

const project = {
  id: 'z3v5x2mq7tbz',
  name: 'Orchard',
  description: 'Trees',
  time_zone: 'Europe/Kyiv',
  allowed_domains: ['example.org'],
  has_picture: false,
}
const endpoint = '/api/projects/' + project.id
const path = '/projects/' + project.id + '/settings'
const statusPath = endpoint + '/tracking-status*'
const start = '2027-06-20T10:00:00.123450Z'
const empty = { server_time: start, has_pageviews: false }
const recorded = {
  server_time: start,
  has_pageviews: true,
  last_pageview: { host: 'new.example.org', time: '2027-06-20T10:00:00.123451Z' },
}

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date('2027-06-20T09:59:00Z') })
  await page.clock.pauseAt(new Date('2027-06-20T10:00:00Z'))
  await page.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await page.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await page.route('/api/projects', (route) => route.fulfill({ json: [project] }))
  await page.route(endpoint, (route) => route.fulfill({ json: project }))
  await page.route(statusPath, (route) => route.fulfill({ json: empty }))
  await page.goto(path)
  await expect(page.getByText('Start collecting pageviews')).toBeVisible()
})

test('after two minutes show troubleshooting and slow down until the first pageview', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Verify installation' }).click()
  await expect(page.getByText(/Open your published site/)).toBeVisible()
  const tips = page.getByText(/domain_not_allowed/)
  const poll = page.waitForResponse(statusPath)
  await page.clock.fastForward(120000)
  await (await poll).finished()
  await expect(tips).toBeVisible()
  let reads = 0
  await page.route(statusPath, (route) => {
    reads++
    return route.fulfill({ json: recorded })
  })
  await page.clock.fastForward(9000)
  await expect(tips).toBeVisible()
  expect(reads).toBe(0)
  await page.clock.fastForward(1000)
  await expect(page.getByText('new.example.org')).toBeVisible()
  await expect(tips).toBeHidden()
  await page.clock.fastForward(3000)
  await expect.poll(() => reads).toBe(2)
})

test('a manual retry prepares a fresh boundary once and preserves later confirmation', async ({
  page,
}) => {
  const reads: (string | null)[] = []
  let fail = true
  await page.route(statusPath, (route) => {
    const boundary = new URL(route.request().url()).searchParams.get('since')
    reads.push(boundary)
    return route.fulfill(
      fail
        ? { status: 500, json: { code: 'internal_error' } }
        : { json: boundary ? recorded : empty },
    )
  })
  await page.getByRole('button', { name: 'Verify installation' }).click()
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()
  await page.clock.fastForward(130000)
  expect(reads).toEqual([null])
  fail = false
  await retry.click()
  await expect(page.getByText(/reload your site/i)).toBeVisible()
  await expect(page.getByText(/domain_not_allowed/)).toBeHidden()
  await page.clock.fastForward(3000)
  const host = page.getByText('new.example.org')
  await expect(host).toBeVisible()
  fail = true
  await page.clock.fastForward(3000)
  await expect(retry).toBeVisible()
  await expect(host).toBeVisible()
  fail = false
  await retry.click()
  await expect(retry).toBeHidden()
  await expect.poll(() => reads).toEqual([null, null, start, start, start])
})

test('returning to the tab respects Retry-After and the remaining retry budget', async ({
  page,
}) => {
  let reads = 0
  await page.route(statusPath, (route) => {
    reads++
    return route.fulfill({
      status: 503,
      headers: { 'Retry-After': reads === 1 ? '30' : '0' },
      json: { code: 'internal_error' },
    })
  })
  const first = page.waitForResponse((response) => response.status() === 503)
  await page.getByRole('button', { name: 'Verify installation' }).click()
  await (await first).finished()
  await expect(page.getByText(/Preparing verification/)).toBeVisible()
  await setHidden(page, true)
  await page.clock.fastForward(15000)
  await setHidden(page, false)
  await expect(page.getByText(/Preparing verification/)).toBeVisible()
  await page.clock.fastForward(14000)
  expect(reads).toBe(1)
  const second = page.waitForResponse((response) => response.status() === 503)
  await page.clock.fastForward(1000)
  await (await second).finished()
  await expect(page.getByText(/Preparing verification/)).toBeVisible()
  await page.clock.fastForward(2000)
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await page.clock.fastForward(60000)
  expect(reads).toBe(3)
})

test('a rate limit also delays manual retry across reconnects', async ({ page, context }) => {
  let reads = 0
  await page.route(statusPath, (route) => {
    reads++
    return route.fulfill(
      reads === 1
        ? { status: 429, headers: { 'Retry-After': '30' }, json: { code: 'too_many_attempts' } }
        : { json: empty },
    )
  })
  await page.getByRole('button', { name: 'Verify installation' }).click()
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeDisabled()
  await context.setOffline(true)
  await page.clock.fastForward(29000)
  await context.setOffline(false)
  await expect(retry).toBeDisabled()
  expect(reads).toBe(1)
  await page.clock.fastForward(1000)
  await retry.click()
  await expect(page.getByText(/Open your published site/)).toBeVisible()
  expect(reads).toBe(2)
})

test('a timeout stops polling until a manual retry and leaving cancels the next poll', async ({
  page,
}) => {
  const stalled = Promise.withResolvers<undefined>()
  const reads: (string | null)[] = []
  await page.route(statusPath, async (route) => {
    reads.push(new URL(route.request().url()).searchParams.get('since'))
    if (reads.length === 1) await stalled.promise
    await route.fulfill({ json: empty })
  })
  await page.getByRole('button', { name: 'Verify installation' }).click()
  await expect.poll(() => reads.length).toBe(1)
  await page.clock.fastForward(15000)
  const retry = page.getByRole('button', { name: 'Try again' })
  await expect(retry).toBeVisible()
  stalled.resolve(undefined)
  await page.clock.fastForward(60000)
  expect(reads).toEqual([null])
  await retry.click()
  await expect(page.getByText(/Open your published site/)).toBeVisible()
  await page.getByRole('button', { name: 'Back to settings' }).click()
  await expect(page.getByText('Start collecting pageviews')).toBeVisible()
  await page.clock.fastForward(130000)
  await expect(page.getByText(/domain_not_allowed/)).toBeHidden()
  expect(reads).toEqual([null, null, null])
})

test('returning to settings and verifying again respects the project Retry-After', async ({
  page,
}) => {
  let reads = 0
  await page.route(statusPath, (route) => {
    reads++
    return route.fulfill(
      reads === 1
        ? { status: 429, headers: { 'Retry-After': '30' }, json: { code: 'too_many_attempts' } }
        : { json: empty },
    )
  })
  const verify = page.getByRole('button', { name: 'Verify installation' })
  await verify.click()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeDisabled()
  await page.getByRole('button', { name: 'Back to settings' }).click()
  await verify.click()
  await page.clock.fastForward(29000)
  await expect(page.getByText(/Preparing verification/)).toBeVisible()
  expect(reads).toBe(1)
  await page.clock.fastForward(1000)
  await expect(page.getByText(/Open your published site/)).toBeVisible()
  expect(reads).toBe(2)
})
