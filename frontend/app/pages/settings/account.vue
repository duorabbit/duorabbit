<script setup lang="ts">
import { PasswordChange } from '~/modules/account'
import { ProfileAvatar } from '~/modules/shell'
import { t } from '~/shared/i18n'
defineOptions({ name: 'AccountPage' })
defineProps<{ email: string }>()
</script>
<template>
  <div>
    <h2 class="mt-2">{{ t('settings.information') }}</h2>
    <p class="mt-4 flex items-center gap-3"><ProfileAvatar :email="email" />{{ email }}</p>
    <PasswordChange />
  </div>
</template>
