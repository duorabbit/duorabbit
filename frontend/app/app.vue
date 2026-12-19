<script setup lang="ts">
import createClient from 'openapi-fetch'
import type { paths } from '~/contract.gen'

const { data: version, error } = useLazyAsyncData('version', async () => {
  const { data } = await createClient<paths>().GET('/api/version')
  if (!data) throw new Error('the server answered with an error')
  return data.version
})
</script>

<template>
  <main>
    <h1>duorabbit</h1>
    <p role="status">
      <template v-if="version">Version {{ version }}</template>
      <template v-else-if="error">
        The server did not return its version. Check that it is running, then reload the page.
      </template>
      <template v-else>Loading the version…</template>
    </p>
  </main>
</template>
