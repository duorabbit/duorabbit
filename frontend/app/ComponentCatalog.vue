<script setup lang="ts">
import { AppBrand, AppButton, AppField } from '~/shared/ui'
import { t } from '~/shared/i18n'
const email = ref('')
</script>
<template>
  <main class="mx-auto grid max-w-md content-start gap-5 px-5 py-16">
    <AppBrand />
    <AppField v-model="email" :label="t('common.email')" type="email" autocomplete="off" />
    <AppField type="password" :label="t('common.password')" disabled />
    <AppField :label="t('common.domain')" :error="t('errors.domain')" />
    <AppField
      :label="t('common.description')"
      type="textarea"
      :hint="t('common.descriptionHint')"
    />
    <AppField type="select" :label="t('settings.theme')">
      <option>{{ t('settings.system') }}</option>
    </AppField>
    <AppButton>{{ t('account.setup') }}</AppButton>
    <AppButton busy>{{ t('common.loading') }}</AppButton>
    <AppButton disabled>{{ t('common.retry') }}</AppButton>
    <AppButton variant="secondary">{{ t('settings.close') }}</AppButton>
    <AppButton variant="ghost">{{ t('common.retry') }}</AppButton>
  </main>
</template>
