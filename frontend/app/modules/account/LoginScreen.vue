<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query'
import { api } from '~/shared/api'
import { accountError, retryAfter, t } from '~/shared/i18n'
import { AppBrand, AppButton, AppField } from '~/shared/ui'
import { needsHttpsWarning } from './transport'
import PasswordField from './PasswordField.vue'

const client = useQueryClient()
const email = ref('')
const password = ref('')
const busy = ref(false)
const address = useTemplateRef<{ focus(): void }>('address')
const secret = useTemplateRef<{ focus(): void }>('secret')
const emailError = ref('')
const passwordError = ref('')
const message = ref('')
const alert = useTemplateRef<{ focus(): void }>('alert')
async function showError(text: string) {
  message.value = text
  await nextTick()
  alert.value?.focus()
}
const remaining = ref(0)
let timer: number | undefined
function startCountdown(seconds: number) {
  const until = Date.now() + seconds * 1000
  function tick() {
    remaining.value = Math.max(0, Math.ceil((until - Date.now()) / 1000))
    if (remaining.value) timer = window.setTimeout(tick, 1000)
  }
  tick()
}
const controller = new AbortController()
const { signal } = controller
onUnmounted(() => {
  controller.abort()
  window.clearTimeout(timer)
  password.value = ''
})

const retryCheck = ref(false)
let accepted = false
async function confirmSession() {
  try {
    const me = await api.GET('/api/me', { cache: 'no-store', signal })
    if (signal.aborted) return
    if (me.response.status === 401) {
      retryCheck.value = false
      await showError(accepted ? t('errors.sessionCookie') : t('errors.connection'))
      return
    }
    if (typeof me.data?.email === 'string' && me.data.email) {
      client.setQueryData(['access'], { screen: 'projects', user: me.data })
      return
    }
    retryCheck.value = true
    await showError(t('errors.server'))
  } catch {
    if (signal.aborted) return
    retryCheck.value = true
    return showError(navigator.onLine ? t('errors.connection') : t('errors.offline'))
  }
}
async function submitCredentials() {
  const login = await api
    .POST('/api/login', {
      body: { email: email.value, password: password.value },
      cache: 'no-store',
      signal,
    })
    .catch(() => undefined)
  if (signal.aborted) return
  accepted = login?.response.status === 200
  if (!login || accepted) return confirmSession()
  if (login.response.status === 429 && login.error?.code === 'too_many_attempts') {
    const seconds = Number(login.response.headers.get('Retry-After'))
    if (Number.isSafeInteger(seconds) && seconds > 0) {
      startCountdown(seconds)
      return
    }
  }
  if (login.response.status === 401 && login.error?.code === 'invalid_credentials') {
    passwordError.value = accountError(login.error.code)
    return
  }
  return showError(t('errors.server'))
}

async function signIn() {
  if (busy.value || remaining.value) return
  message.value = ''
  emailError.value = ''
  passwordError.value = ''
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value)) {
    emailError.value = t('errors.invalidEmail')
    address.value?.focus()
    return
  }
  if (!password.value) {
    secret.value?.focus()
    passwordError.value = t('errors.passwordRequired')
    return
  }
  if (!navigator.onLine) return showError(t('errors.offline'))
  busy.value = true
  try {
    if (retryCheck.value) await confirmSession()
    else await submitCredentials()
  } finally {
    busy.value = false
    await nextTick()
    if (passwordError.value || remaining.value) secret.value?.focus()
  }
}
</script>
<template>
  <div class="flex min-h-dvh">
    <article class="m-auto w-full max-w-[440px] px-[22px] pt-16 pb-[104px] min-[661px]:px-8">
      <AppBrand class="mb-8" />
      <h1>{{ t('account.login') }}</h1>
      <p class="mt-[9px] leading-normal text-(--muted)">{{ t('account.loginIntro') }}</p>
      <form class="mt-[27px] grid gap-[18px]" method="post" novalidate @submit.prevent="signIn">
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
