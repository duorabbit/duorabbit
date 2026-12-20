<script setup lang="ts">
import { AccountHeader, AccountScreen, useAccess } from '~/modules/account'
import { ProjectsScreen } from '~/modules/projects'
import { AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
const { access, masked, session, retry, online, error } = useAccess()
const failure = useTemplateRef<HTMLElement>('failure')
watchPostEffect(() => {
  if (masked.value) failure.value?.querySelector('button')?.focus()
})
</script>
<template>
  <main :class="{ pending: masked || !access }">
    <p v-if="!online" role="status" class="offline">{{ t('common.offline') }}</p>
    <p v-if="online && !error && (!access || masked)" role="status">{{ t('common.loading') }}</p>
    <section v-if="error" ref="failure">
      <p role="alert">{{ t(error) }}</p>
      <AppButton @click="retry">{{ t('common.retry') }}</AppButton>
    </section>
    <div v-if="access" v-show="!masked" :key="session">
      <p v-if="'notice' in access && access.notice" role="alert" class="px-16 pt-5 text-center">
        {{ access.notice }}
      </p>
      <template v-if="access.screen === 'projects'">
        <AccountHeader :email="access.user.email" />
        <ProjectsScreen :first-visit="access.firstVisit ?? false" />
      </template>
      <AccountScreen v-else :mode="access.screen" />
    </div>
  </main>
</template>
<style scoped>
.offline {
  position: fixed;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 10;
  background: var(--text);
  color: var(--surface);
  padding: 4px 12px;
  border-radius: 20px;
  pointer-events: none;
}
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
