import { mockTrackingHistory } from './tracking-history'
import { expect, test, type Locator, type Page } from '@playwright/test'
const project = {
  id: 'z3v5x2mq7tbz',
  name: 'Orchard',
  description: 'Trees',
  time_zone: 'UTC',
  allowed_domains: [],
  has_picture: false,
}
const endpoint = '/api/projects/' + project.id
const path = '/projects/' + project.id + '/settings'
test.beforeEach(async ({ context }) => {
  await context.route('/api/setup', (route) => route.fulfill({ json: { needed: false } }))
  await context.route('/api/me', (route) => route.fulfill({ json: { email: 'owner@example.org' } }))
  await context.route('/api/projects', (route) => route.fulfill({ json: [project] }))
  await context.route(endpoint, (route) => route.fulfill({ json: project }))
  await context.route(endpoint + '/picture', (route) => route.abort())
})
async function picture(page: Page, color: string) {
  const buffer = await page.evaluate((color) => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200
    canvas.height = 800
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Missing context')
    ctx.fillStyle = color
    ctx.fillRect(0, 0, 1200, 800)
    ctx.fillStyle = 'blue'
    ctx.fillRect(0, 0, 200, 800)
    return canvas.toDataURL().split(',')[1] ?? ''
  }, color)
  return { name: 'site.png', mimeType: 'image/png', buffer: Buffer.from(buffer, 'base64') }
}
async function expectPicture(avatar: Locator, color: 'red' | 'green') {
  await expect(avatar).toBeVisible()
  await expect
    .poll(() =>
      avatar.evaluateAll((images) => {
        const image = images[0]
        if (!(image instanceof HTMLImageElement) || !image.complete || !image.naturalWidth)
          return []
        const context = document.createElement('canvas').getContext('2d')
        if (!context) throw new Error('Missing context')
        context.drawImage(
          image,
          Math.floor(image.naturalWidth / 2),
          Math.floor(image.naturalHeight / 2),
          1,
          1,
          0,
          0,
          1,
          1,
        )
        return Array.from(context.getImageData(0, 0, 1, 1).data)
      }),
    )
    .toEqual(color === 'red' ? [255, 0, 0, 255] : [0, 128, 0, 255])
}

test.beforeEach(mockTrackingHistory)

test('replacing and removing a picture updates both tabs and preserves the General draft', async ({
  context,
  page,
}) => {
  let bytes: Buffer | null = null
  let reads = 0
  const current = () => ({ ...project, has_picture: !!bytes })
  await context.route('/api/projects', (route) => route.fulfill({ json: [current()] }))
  await context.route(endpoint, (route) => route.fulfill({ json: current() }))
  await context.route(endpoint + '/picture', (route) => {
    const req = route.request()
    if (req.method() === 'GET') {
      reads++
      return bytes ? route.fulfill({ body: bytes, contentType: 'image/png' }) : route.abort()
    }
    bytes = req.method() === 'DELETE' ? null : req.postDataBuffer()
    return route.fulfill({ status: 204 })
  })
  const list = await context.newPage()
  await list.goto('/projects')
  await page.goto(path)
  const name = page.getByLabel('Project name')
  await name.fill('Draft')
  expect(reads).toBe(0)
  const avatar = list.locator('li img')
  for (const color of ['red', 'green'] as const) {
    await page.locator('input[type=file]').setInputFiles(await picture(page, color))
    await page.getByText('Save picture').click()
    await expectPicture(avatar, color)
    await expectPicture(page.getByRole('group', { name: 'Quick access' }).locator('img'), color)
    await expectPicture(page.locator('form img'), color)
    await expectPicture(page.getByRole('button', { name: /Switch project/ }).locator('img'), color)
    await page.getByRole('button', { name: /Switch project/ }).click()
    await expectPicture(page.locator('[role=dialog] img'), color)
    await page.keyboard.press('Escape')
    await expect(name).toHaveValue('Draft')
  }
  const beforeRemoval = reads
  await page.getByText('Remove picture', { exact: true }).click()
  await page.getByRole('dialog').getByText('Remove picture', { exact: true }).click()
  await expect(avatar).toHaveCount(0)
  expect(reads).toBe(beforeRemoval)
  await expect(name).toHaveValue('Draft')
})

test('a dropped picture can be cropped with the keyboard and cancelled on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 })
  let writes = 0
  await page.route(endpoint + '/picture', (route) => {
    writes++
    return route.fulfill({ status: 204 })
  })
  await page.goto(path)
  const input = page.locator('input[type=file]')
  for (const mimeType of ['image/svg+xml', 'image/png']) {
    await input.setInputFiles({ name: 'broken', mimeType, buffer: Buffer.from('<svg/>') })
    await expect(page.getByRole('alert')).toContainText('Choose a valid')
  }
  const file = await picture(page, 'red')
  const transfer = await page.evaluateHandle(
    (bytes) => {
      const data = new DataTransfer()
      data.items.add(new File([new Uint8Array(bytes)], 'site.png', { type: 'image/png' }))
      return data
    },
    [...file.buffer],
  )
  await page.getByText('Choose picture').dispatchEvent('drop', { dataTransfer: transfer })
  const canvas = page.locator('canvas')
  await expect(canvas).toHaveAttribute('width', '512')
  await expect(canvas).toHaveAttribute('height', '512')
  const pixel = () =>
    canvas.evaluate((node: HTMLCanvasElement) =>
      Array.from(node.getContext('2d')?.getImageData(0, 0, 1, 1).data ?? []),
    )
  expect(await pixel()).toEqual([255, 0, 0, 255])
  await canvas.press('ArrowRight')
  await expect.poll(pixel).toEqual([0, 0, 255, 255])
  await page.getByLabel('Zoom').press('End')
  await expect(canvas).toHaveAttribute('width', '200')
  expect(
    await page.getByRole('dialog').evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true)
  await page.keyboard.press('Escape')
  await expect(canvas).toHaveCount(0)
  expect(writes).toBe(0)
})

test('a lost response needs matching bytes before replacing the previous picture', async ({
  page,
  context,
}) => {
  await page.goto('/projects')
  const old = await picture(page, 'red')
  const next = await picture(page, 'green')
  let stored: Buffer = old.buffer
  let sent: Buffer | undefined
  let writes = 0
  const current = { ...project, has_picture: true }
  await context.route(endpoint, (route) => route.fulfill({ json: current }))
  await context.route('/api/projects', (route) => route.fulfill({ json: [current] }))
  await context.route(endpoint + '/picture', (route) => {
    const request = route.request()
    if (request.method() === 'GET') return route.fulfill({ body: stored, contentType: 'image/png' })
    writes++
    sent = request.postDataBuffer() ?? undefined
    return route.abort()
  })
  const list = await context.newPage()
  await list.goto('/projects')
  const other = list.locator('li img')
  await expectPicture(other, 'red')
  await page.goto(path)
  const avatar = page.locator('form img')
  await expectPicture(avatar, 'red')
  await page.locator('input[type=file]').setInputFiles(next)
  await page.getByText('Save picture').click()
  const check = page.getByRole('button', { name: 'Check again' })
  await expect(check).toBeVisible()
  await expectPicture(avatar, 'red')
  await expectPicture(other, 'red')
  if (!sent) throw new Error('Missing uploaded picture')
  expect(sent.length).toBeLessThanOrEqual(1048576)
  stored = sent
  await check.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expectPicture(avatar, 'green')
  await expectPicture(other, 'green')
  expect(writes).toBe(1)
})
