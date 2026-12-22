<script setup lang="ts">
import { PasswordChange } from '~/modules/account'
import { PersonalSettings } from '~/modules/settings'
import { ProfileAvatar } from '~/modules/shell'
import { t } from '~/shared/i18n'
defineOptions({ name: 'AccountPage' })
defineProps<{ returnTo: string; email: string }>()
</script>
<template>
  <PersonalSettings :return-to="returnTo">
    <h1>{{ t('settings.account') }}</h1>
    <h2 class="mt-8">{{ t('settings.information') }}</h2>
    <p class="mt-4 flex items-center gap-3"><ProfileAvatar :email="email" />{{ email }}</p>
    <PasswordChange />
  </PersonalSettings>
</template>
