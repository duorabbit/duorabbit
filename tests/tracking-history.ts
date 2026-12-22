import type { BrowserContext } from '@playwright/test'

export async function mockTrackingHistory({ context }: { context: BrowserContext }) {
  await context.route('/api/projects/*/tracking-status*', (route) =>
    route.fulfill({ json: { server_time: '2027-06-20T10:00:00.000000Z', has_pageviews: false } }),
  )
}
