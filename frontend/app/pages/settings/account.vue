<script setup lang="ts">
import { PasswordChange } from '~/modules/account'
import { ProfileAvatar } from '~/modules/shell'
import { t } from '~/shared/i18n'
defineOptions({ name: 'AccountPage' })
defineProps<{ email: string }>()
definePageMeta({ scrollToTop: false })
</script>
<template>
  <div>
    <section class="mt-3 flex flex-wrap items-center justify-between gap-3">
      <h2 class="text-sm!">{{ t('settings.information') }}</h2>
      <p class="flex min-w-0 items-center gap-2 font-medium">
        <ProfileAvatar :email="email" /><span>{{ email }}</span>
      </p>
    </section>
    <PasswordChange />
  </div>
</template>
