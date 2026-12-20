<script setup lang="ts">
import { IconLogout } from '@tabler/icons-vue'
import { AppBrand, AppButton } from '~/shared/ui'
import { api } from '~/shared/api'
import { t } from '~/shared/i18n'
import { checkSession } from './access'

defineProps<{ email: string }>()
const emit = defineEmits<{ signedOut: [] }>()
const busy = ref(false)
const message = ref('')
const controller = new AbortController()
onBeforeUnmount(() => {
  controller.abort()
})

async function signOut() {
  if (busy.value) return
  if (!navigator.onLine) {
    message.value = t('errors.offline')
    return
  }
  busy.value = true
  message.value = ''
  const { signal } = controller
  const result = await api.POST('/api/logout', { signal }).catch(() => undefined)
  const ended =
    result?.response.status === 204 ||
    (await checkSession(signal).catch(() => undefined))?.screen === 'login'
  if (signal.aborted) return
  if (ended) emit('signedOut')
  else message.value = t('errors.signOut')
  busy.value = false
}
</script>
<template>
  <header>
    <AppBrand />
    <div>
      <span>{{ email }}</span>
      <AppButton variant="secondary" :busy="busy" @click="signOut">
        <IconLogout aria-hidden="true" />{{ t('account.signOut') }}
      </AppButton>
    </div>
  </header>
  <p v-if="message" role="alert" class="mt-4 text-center">{{ message }}</p>
</template>
<style scoped>
header,
header > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
header {
  padding: 12px max(5%, 68px) 12px 5%;
  border-bottom: 1px solid var(--line);
}
span {
  color: var(--muted);
  font-size: 13px;
}
button {
  flex: none;
}
@media (max-width: 620px) {
  header {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    padding: 12px 5%;
  }
  header > div {
    flex-wrap: wrap;
  }
}
</style>
