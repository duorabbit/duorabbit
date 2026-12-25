<script setup lang="ts">
import { useFormViewport } from '~/shared/ui/useFormViewport'
import { AppBrand, AppButton, AppField } from '~/shared/ui'
import { needsHttpsWarning } from './transport'
import PasswordField from './PasswordField.vue'
import { retryAfter, t } from '~/shared/i18n'
import { useLogin } from './useLogin'

const { email, password, emailError, passwordError, message, busy, remaining, retryCheck, signIn } =
  useLogin()
useFormViewport(useTemplateRef<HTMLFormElement>('form'))
</script>
<template>
  <div class="flex min-h-dvh">
    <article class="m-auto w-full max-w-[440px] px-[22px] pt-16 pb-[104px] min-[661px]:px-8">
      <AppBrand class="mb-8" />
      <h1>{{ t('account.login') }}</h1>
      <p class="mt-[9px] leading-normal text-(--muted)">{{ t('account.loginIntro') }}</p>
      <form
        ref="form"
        class="mt-[27px] grid gap-[18px]"
        method="post"
        novalidate
        @submit.prevent="signIn"
      >
        <p v-if="needsHttpsWarning()" class="text-(--error)">{{ t('account.httpsWarning') }}</p>
        <fieldset class="grid gap-[18px]" :disabled="busy || retryCheck">
          <AppField
            ref="address"
            v-model="email"
            :error="emailError"
            type="email"
            name="email"
            required
            autocomplete="username"
            :label="t('account.email')"
            :placeholder="t('account.emailPlaceholder')"
            @input="emailError = ''"
          />
          <PasswordField
            ref="secret"
            v-model="password"
            :error="remaining ? retryAfter(remaining) : passwordError"
            autocomplete="current-password"
            @update:model-value="passwordError = ''"
          />
        </fieldset>
        <div v-if="message" ref="alert" role="alert" tabindex="-1" class="text-(--error)">
          {{ message }}
        </div>
        <AppButton type="submit" :busy="busy" :disabled="remaining > 0">{{
          retryCheck ? t('common.retry') : t('account.signIn')
        }}</AppButton>
      </form>
    </article>
  </div>
</template>
