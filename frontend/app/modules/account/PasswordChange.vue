<script setup lang="ts">
import { IconCircleCheck } from '@tabler/icons-vue'
import { AppButton, AppField } from '~/shared/ui'
import { t } from '~/shared/i18n'
import { needsHttpsWarning } from './transport'
import { usePasswordChange } from './usePasswordChange'
const { current, next, repeat, currentError, nextError, mismatch, submit, busy, changed, message } =
  usePasswordChange()
</script>
<template>
  <form
    class="mt-4 grid gap-4 border-t border-(--line) pt-4"
    @input="changed = false"
    @submit.prevent="submit"
  >
    <h2 class="text-sm!">{{ t('account.security') }}</h2>
    <p v-if="changed" role="status" class="flex items-center gap-2 text-(--success)">
      <IconCircleCheck aria-hidden="true" />{{ t('account.changed') }}
    </p>
    <p class="-mt-2 text-caption text-(--muted)">{{ t('account.consequences') }}</p>
    <p v-if="needsHttpsWarning()" role="alert">{{ t('account.httpsWarning') }}</p>
    <AppField
      ref="currentField"
      v-model="current"
      :error="currentError"
      type="password"
      required
      autocomplete="current-password"
      :label="t('account.current')"
      @input="currentError = ''"
    />
    <div class="grid grid-cols-[repeat(auto-fit,minmax(min(100%,210px),1fr))] gap-4">
      <AppField
        ref="nextField"
        v-model="next"
        :error="nextError"
        type="password"
        required
        autocomplete="new-password"
        :label="t('account.new')"
        @input="nextError = ''"
      />
      <AppField
        ref="repeatField"
        v-model="repeat"
        type="password"
        required
        autocomplete="new-password"
        :label="t('account.repeat')"
        :error="mismatch"
      />
    </div>
    <p v-if="message" ref="formError" tabindex="-1" role="alert" class="text-(--error)">
      {{ message }}
    </p>
    <AppButton :busy="busy" type="submit" class="md:justify-self-start">{{
      t('account.change')
    }}</AppButton>
  </form>
</template>
