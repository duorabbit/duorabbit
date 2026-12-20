<script setup lang="ts">
import { useQueryClient } from '@tanstack/vue-query'
import { api, requestErrorKey } from '~/shared/api'
import SetupSteps from '~/shared/ui/SetupSteps.vue'
import { needsHttpsWarning } from './transport'
import SetupArt from './SetupArt.vue'
import { AppBrand, AppButton, AppField } from '~/shared/ui'
import { accountError, t } from '~/shared/i18n'
import PasswordField from './PasswordField.vue'
import { checkAccess, checkSession } from './access'

const client = useQueryClient()
const email = ref('')
const password = ref('')
const emailField = useTemplateRef<{ focus(): void }>('emailField')
const passwordField = useTemplateRef<{ focus(): void }>('passwordField')
const emailError = ref('')
const passwordError = ref('')
const message = ref('')
const alert = useTemplateRef<HTMLParagraphElement>('alert')
const busy = ref(false)
const controller = new AbortController()
const { signal } = controller
onBeforeUnmount(() => {
  controller.abort()
})

const phase = ref<'form' | 'created' | 'existing' | 'unknown'>('form')

async function register() {
  // Until a response arrives, the server may already have created the owner.
  const result = await api
    .POST('/api/setup', {
      body: { email: email.value, password: password.value },
      signal,
      cache: 'no-store',
    })
    .catch(() => undefined)
  if (!result) {
    phase.value = 'unknown'
    return
  }
  if (signal.aborted) return
  const code = result.error?.code
  if (result.response.status === 201 || code === 'already_set_up') {
    password.value = ''
    phase.value = result.response.status === 201 ? 'created' : 'existing'
    return
  }
  if (code === 'invalid_email') emailError.value = accountError(code)
  else if (code === 'invalid_password' || code === 'weak_password')
    passwordError.value = accountError(code)
  else message.value = t('errors.server')
  await nextTick()
  if (emailError.value) emailField.value?.focus()
  if (passwordError.value) passwordField.value?.focus()
}

async function submit() {
  if (busy.value) return
  busy.value = true
  emailError.value = passwordError.value = message.value = ''
  try {
    if (!navigator.onLine) {
      message.value = t('errors.offline')
      return
    }
    if (phase.value === 'form') await register()
    if (phase.value === 'form' || signal.aborted) return
    const access =
      phase.value === 'unknown' ? await checkAccess(signal) : await checkSession(signal)
    signal.throwIfAborted()
    if (access.screen === 'setup') {
      phase.value = 'form'
      message.value = t('errors.connection')
      return
    }
    password.value = ''
    if (phase.value === 'existing') access.notice = t('account.alreadySetUp')
    else if (phase.value === 'created' && access.screen === 'login')
      access.notice = t('account.createdWithoutSession')
    else if (access.screen === 'projects') access.firstVisit = true
    client.setQueryData(['access'], access)
  } catch (error) {
    message.value = t(requestErrorKey(error))
  } finally {
    busy.value = false
    await nextTick()
    alert.value?.focus()
  }
}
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
        <AppButton type="submit" :busy="busy">{{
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
