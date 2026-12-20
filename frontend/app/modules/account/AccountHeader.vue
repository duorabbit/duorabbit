<script setup lang="ts">
import { IconLogout } from '@tabler/icons-vue'
import { AppBrand, AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
import { useLogout } from './useLogout'

defineProps<{ email: string }>()
const { busy, message, signOut } = useLogout()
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
