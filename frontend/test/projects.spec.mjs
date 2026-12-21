import { build } from 'bun'
import { expect, test } from '@playwright/test'

test('reopening projects reuses fresh data, refreshes stale data and releases inactive data', async ({
  page,
}) => {
  await page.clock.install()
  await page.route('https://dashboard.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main></main>' }),
  )
  let reads = 0
  const refresh = Promise.withResolvers()
  const later = Promise.withResolvers()
  const reload = Promise.withResolvers()
  await page.route('**/api/projects', async (route) => {
    const attempt = ++reads
    if (attempt === 2) await refresh.promise
    if (attempt === 3) await later.promise
    if (attempt === 4) await reload.promise
    await route.fulfill({
      json: [
        {
          id: 'a3v5x2mq7tbz',
          name: 'Removed ' + attempt,
          allowed_domains: [],
          time_zone: 'UTC',
          description: '',
          has_picture: false,
          delete_at: '2028-12-27T09:30:00Z',
        },
        {
          id: 'k3v5x2mq7tbz',
          name: 'Shop ' + attempt,
          allowed_domains: [],
          time_zone: 'UTC',
          description: '',
          has_picture: false,
        },
      ],
    })
  })
  await page.goto('https://dashboard.test/')
  const { outputs } = await build({ entrypoints: ['frontend/test/projects.mjs'], format: 'iife' })
  await page.addScriptTag({ content: await outputs[0].text() })
  const list = page.locator('output')
  async function reopen(delay) {
    await page.getByText('Close').click()
    await expect(list).toHaveCount(0)
    await page.clock.fastForward(delay)
    await page.getByText('Open').click()
  }
  await expect(list).toHaveText('Shop 1')
  await expect(page.locator('aside')).toHaveText('Removed 1')
  await reopen(55000)
  await expect(list).toHaveText('Shop 1')
  expect(reads).toBe(1)
  await reopen(6000)
  await expect.poll(() => reads).toBe(2)
  await expect(list).toHaveText('Shop 1')
  refresh.resolve()
  await expect(list).toHaveText('Shop 2')
  await reopen(590000)
  await expect.poll(() => reads).toBe(3)
  await expect(list).toHaveText('Shop 2')
  later.resolve()
  await expect(list).toHaveText('Shop 3')
  await reopen(600000)
  await expect.poll(() => reads).toBe(4)
  await expect(list).toHaveText('Loading')
  reload.resolve()
  await expect(list).toHaveText('Shop 4')
  await expect(page.locator('aside')).toHaveText('Removed 4')
  expect(reads).toBe(4)
})
