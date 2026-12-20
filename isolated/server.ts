import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { test as base } from '@playwright/test'

// Only the process that owns the empty directory can supply the address for writes.
export const test = base.extend({
  // eslint-disable-next-line no-empty-pattern -- Playwright requires destructuring even without dependencies.
  baseURL: async ({}, use) => {
    const data = await mkdtemp(join(tmpdir(), 'duorabbit-'))
    try {
      const server = spawn('bin/duorabbit', {
        env: { HTTP_ADDR: '127.0.0.1:0', DATA_DIR: data },
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      const closed = once(server, 'close')
      try {
        const lines = createInterface({ input: server.stdout })
        const timeout = setTimeout(() => {
          lines.close()
        }, 10_000)
        lines.once('close', () => {
          clearTimeout(timeout)
        })
        for await (const line of lines) {
          const address = /msg=listening addr=(127\.0\.0\.1:\d+)$/.exec(line)?.[1]
          if (address) {
            clearTimeout(timeout)
            await use('http://' + address)
            return
          }
        }
        throw new Error('duoRabbit did not report a listening address')
      } finally {
        server.kill()
        await closed
      }
    } finally {
      await rm(data, { recursive: true, force: true })
    }
  },
})
