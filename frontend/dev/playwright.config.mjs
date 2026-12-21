import { defineConfig } from '@playwright/test'

export default defineConfig({
  outputDir: '../../test-results/catalog',
  use: { baseURL: 'http://localhost:3186' },
  webServer: {
    command: 'bun run --cwd .. dev --port 3186',
    url: 'http://localhost:3186/dev/ui',
  },
})
