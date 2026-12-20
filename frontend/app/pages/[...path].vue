<script setup lang="ts">
import { AccountScreen, useAccess } from '~/modules/account'
import { ProjectsScreen } from '~/modules/projects'
import { t } from '~/shared/i18n'
const { access, retry } = useAccess()
</script>
<template>
  <main>
    <p v-if="!access" role="status">{{ t('common.loading') }}</p>
    <section v-else-if="access.screen === 'error'">
      <p role="alert">{{ t(access.message) }}</p>
      <button type="button" @click="retry">{{ t('common.retry') }}</button>
    </section>
    <ProjectsScreen v-else-if="access.screen === 'projects'" />
    <AccountScreen v-else :mode="access.screen" />
  </main>
</template>
