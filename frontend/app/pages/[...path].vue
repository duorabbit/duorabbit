<script setup lang="ts">
import { AccountHeader, AccountScreen, useAccess } from '~/modules/account'
import { ProjectsScreen } from '~/modules/projects'
import { AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
const { access, masked, session, endSession, retry } = useAccess()
</script>
<template>
  <main :class="{ pending: masked || !access || access.screen === 'error' }">
    <p v-if="!access || masked" role="status">{{ t('common.loading') }}</p>
    <section v-if="access?.screen === 'error'">
      <p role="alert">{{ t(access.message) }}</p>
      <AppButton @click="retry">{{ t('common.retry') }}</AppButton>
    </section>
    <div v-else-if="access" v-show="!masked" :key="session">
      <p v-if="'notice' in access && access.notice" role="alert" class="px-16 pt-5 text-center">
        {{ access.notice }}
      </p>
      <template v-if="access.screen === 'projects'">
        <AccountHeader :email="access.user.email" @signed-out="endSession" />
        <ProjectsScreen :first-visit="access.firstVisit ?? false" @unauthenticated="endSession" />
      </template>
      <AccountScreen v-else :mode="access.screen" />
    </div>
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
