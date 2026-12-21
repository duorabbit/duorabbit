<script setup lang="ts">
import SetupSteps from '~/shared/ui/SetupSteps.vue'
import { needsHttpsWarning } from './transport'
import SetupArt from './SetupArt.vue'
import { AppBrand, AppButton, AppField } from '~/shared/ui'
import PasswordField from './PasswordField.vue'
import { t } from '~/shared/i18n'
import { useRegistration } from './useRegistration'

const { email, password, emailError, passwordError, message, busy, phase, submit } =
  useRegistration()
</script>
<template>
  <div class="split">
    <aside>
      <div class="w-full"><AppBrand large /><SetupArt /></div>
    </aside>
    <article>
      <AppBrand class="mobile" />
      <SetupSteps step="account" />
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
            :hint="passwordError ? '' : t('account.passwordHint')"
          />
        </template>
        <p v-if="message" ref="alert" tabindex="-1" role="alert">{{ message }}</p>
        <p v-if="phase === 'created' && busy" role="status">{{ t('account.checkSession') }}</p>
        <AppButton v-else type="submit" :busy="busy">{{
          phase === 'form' ? t('account.create') : busy ? t('common.loading') : t('common.retry')
        }}</AppButton>
      </form>
    </article>
  </div>
</template>
<style scoped>
.split {
  display: grid;
  grid-template-columns: 46% 1fr;
  min-height: 100dvh;
}
aside {
  display: grid;
  place-items: center;
  background: var(--mast);
  padding: 40px 25px 110px;
}
article {
  margin: auto;
  width: min(100%, 440px);
  padding: 64px 32px 104px;
}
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
@media (min-width: 661px) {
  .mobile {
    display: none;
  }
}
@media (max-width: 900px) {
  .split {
    grid-template-columns: 40% 1fr;
  }
  aside {
    padding-inline: 12px;
  }
  article {
    padding-inline: 24px;
  }
}
@media (max-width: 660px) {
  .split {
    display: flex;
  }
  aside {
    display: none;
  }
  article {
    padding-inline: 22px;
  }
  .mobile {
    margin-bottom: 35px;
  }
}
</style>
