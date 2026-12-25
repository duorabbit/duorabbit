<script setup lang="ts">
import SetupLayout from '~/shared/ui/SetupLayout.vue'
import { needsHttpsWarning } from './transport'
import { AppButton, AppField } from '~/shared/ui'
import PasswordField from './PasswordField.vue'
import { t } from '~/shared/i18n'
import { useRegistration } from './useRegistration'

const { email, password, emailError, passwordError, message, busy, phase, submit } =
  useRegistration()
const passwordHint = computed(() => t('account.passwordHint'))
</script>
<template>
  <SetupLayout step="account">
    <template v-if="phase === 'form'">
      <h1>{{ t('account.setup') }}</h1>
      <p>{{ t('account.setupIntro') }}</p>
      <p v-if="needsHttpsWarning()" role="alert">{{ t('account.httpsWarning') }}</p>
    </template>
    <h1 v-else-if="phase === 'created'">{{ t('account.created') }}</h1>
    <h1 v-else-if="phase === 'existing'">{{ t('account.alreadySetUp') }}</h1>
    <h1 v-else>{{ t('account.checkSetup') }}</h1>
    <form novalidate @submit.prevent="submit">
      <template v-if="phase === 'form'">
        <AppField
          ref="emailField"
          v-model="email"
          :error="emailError"
          type="email"
          name="email"
          :placeholder="t('account.emailPlaceholder')"
          :label="t('account.email')"
          autocomplete="username"
          required
        />
        <PasswordField
          ref="passwordField"
          v-model="password"
          :error="passwordError"
          autocomplete="new-password"
          :hint="passwordError === passwordHint ? '' : passwordHint"
        />
      </template>
      <p v-if="message" ref="alert" tabindex="-1" role="alert">{{ message }}</p>
      <p v-if="phase === 'created' && busy" role="status">{{ t('account.checkSession') }}</p>
      <AppButton v-else type="submit" :busy="busy">{{
        phase === 'form' ? t('account.create') : busy ? t('common.loading') : t('common.retry')
      }}</AppButton>
    </form>
  </SetupLayout>
</template>
<style scoped>
p {
  margin-top: 9px;
  color: var(--muted);
  line-height: 1.5;
}
p[role='alert'] {
  color: var(--error);
}
form {
  margin-top: 27px;
  display: grid;
  gap: 18px;
}
</style>
