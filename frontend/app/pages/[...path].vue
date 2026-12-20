<script setup lang="ts">
import { AccountScreen, useAccess } from '~/modules/account'
import { ProjectsScreen } from '~/modules/projects'
import { AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
const { access, retry } = useAccess()
</script>
<template>
  <main :class="{ pending: !access || access.screen === 'error' }">
    <p v-if="!access" role="status">{{ t('common.loading') }}</p>
    <section v-else-if="access.screen === 'error'">
      <p role="alert">{{ t(access.message) }}</p>
      <AppButton @click="retry">{{ t('common.retry') }}</AppButton>
    </section>
    <template v-else>
      <p v-if="'notice' in access && access.notice" role="alert" class="px-16 pt-5 text-center">
        {{ access.notice }}
      </p>
      <ProjectsScreen
        v-if="access.screen === 'projects'"
        :first-visit="access.firstVisit ?? false"
        @unauthenticated="retry"
      />
      <AccountScreen v-else :mode="access.screen" />
    </template>
  </main>
</template>
<style scoped>
.pending {
  display: grid;
  place-content: center;
  text-align: center;
  padding: 68px 24px;
}
.pending button {
  margin: 16px auto 0;
}
</style>
