import { expect, test } from '@playwright/test'
import { Glob, file } from 'bun'

test('the production dashboard excludes the development route, examples and sample data', async () => {
  const assets = new Glob('backend/internal/ui/dist/dashboard/**/*.{js,css,html,json}')
  const paths = Array.from(assets.scanSync())
  expect(paths.some((path) => path.endsWith('.js'))).toBe(true)
  for (const path of paths) {
    expect(await file(path).text(), path).not.toMatch(
      /\/dev\/ui|ComponentCatalog|UI catalog|mira@example\.test/,
    )
  }
})
