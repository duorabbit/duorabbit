import assert from 'node:assert/strict'
import { ESLint } from 'eslint'

const eslint = new ESLint()
// Use a real component path so the TypeScript project and Nuxt aliases match the dashboard.
async function lint(statement, component = 'projects/ProjectsScreen.vue') {
  const [result] = await eslint.lintText(
    `<script setup lang="ts">\n${statement}\n</script>\n<template><div /></template>`,
    { filePath: 'frontend/app/modules/' + component },
  )
  return result.messages
}

assert.deepEqual(await lint("import { useProjects } from './queries'\nuseProjects()"), [])
for (const source of ['../../shared/api', '~/shared/api', '@/shared/api', '~~/app/shared/api']) {
  const messages = await lint(`import { request as send } from '${source}'\nvoid send`)
  assert(
    messages.some(({ ruleId }) => ruleId === 'import-x/no-restricted-paths'),
    source,
  )
}
const direct = await lint("import createClient from 'openapi-fetch'\nvoid createClient")
assert(direct.some(({ ruleId }) => ruleId === 'no-restricted-imports'))
const raw = await lint("import { listProjects } from './requests'\nvoid listProjects")
assert(raw.some(({ ruleId }) => ruleId === 'import-x/no-restricted-paths'))
const shell = await lint(
  "import {useAccess} from '~/modules/account'\nvoid useAccess",
  'shell/AppShell.vue',
)
assert(shell.some(({ ruleId }) => ruleId === 'import-x/no-restricted-paths'))
