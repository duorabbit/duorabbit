import { defineConfig } from '@playwright/test'

// The host and port of a running server. Without it the tests start bin/duorabbit on a free port,
// and Playwright puts the address from its log here.
const { SERVER_ADDR } = process.env

export default defineConfig({
  testDir: 'tests',
  use: { baseURL: `http://${SERVER_ADDR ?? ''}` },
  webServer: SERVER_ADDR
    ? undefined
    : {
        // The stop signal reaches the shell too, and the empty trap lets it wait for the server
        // before it removes the data.
        command: `data=$(mktemp -d); trap 'rm -rf "$data"' EXIT; trap : TERM; DATA_DIR=$data bin/duorabbit`,
        env: { HTTP_ADDR: '127.0.0.1:0' },
        wait: { stdout: /msg=listening addr=(?<server_addr>\S+)\n/ },
        gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
      },
})
