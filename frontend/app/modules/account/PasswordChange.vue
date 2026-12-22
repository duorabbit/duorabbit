<script setup lang="ts">
import { AppButton, AppField } from '~/shared/ui'
import { t } from '~/shared/i18n'
import { needsHttpsWarning } from './transport'
import { usePasswordChange } from './usePasswordChange'
const { current, next, repeat, mismatch, submit, busy, changed, message } = usePasswordChange()
</script>
<template>
  <form class="mt-8 grid max-w-md gap-4 border-t border-(--line) pt-6" @submit.prevent="submit">
    <h2>{{ t('account.security') }}</h2>
    <p class="text-(--muted)">{{ t('account.consequences') }}</p>
    <p v-if="needsHttpsWarning()" role="alert">{{ t('account.httpsWarning') }}</p>
    <AppField
      v-model="current"
      type="password"
      required
      autocomplete="current-password"
      :label="t('account.current')"
    />
    <AppField
      v-model="next"
      type="password"
      required
      autocomplete="new-password"
      :label="t('account.new')"
    />
    <AppField
      v-model="repeat"
      type="password"
      required
      autocomplete="new-password"
      :label="t('account.repeat')"
      :error="mismatch"
    />
    <p v-if="message" role="alert" class="text-(--error)">{{ message }}</p>
    <p v-if="changed" role="status">{{ t('account.changed') }}</p>
    <AppButton :busy="busy" type="submit" class="justify-self-start">{{
      t('account.change')
    }}</AppButton>
  </form>
</template>
