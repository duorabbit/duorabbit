import { useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { accountError, t } from '~/shared/i18n'
import { accountKeys } from './keys'
import { checkSession } from './access'
import { login } from './requests'

export function useLogin() {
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
  let missingSessionMessage = ''
  async function confirmSession() {
    try {
      const access = await checkSession(signal)
      if (signal.aborted) return
      if (access.screen === 'login') {
        retryCheck.value = false
        await showError(missingSessionMessage)
        return
      }
      client.setQueryData(accountKeys.access(), access)
    } catch (error) {
      if (signal.aborted) return
      retryCheck.value = true
      return showError(t(requestErrorKey(error)))
    }
  }
  async function submitCredentials() {
    try {
      await login({ email: email.value, password: password.value }, signal)
      missingSessionMessage = t('errors.sessionCookie')
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof ApiError) {
        if (error.kind === 'unauthorized' && error.code === 'invalid_credentials') {
          passwordError.value = accountError(error.code)
          return
        }
        if (error.kind === 'rate-limit') {
          const value = error.retryAfter ?? ''
          const seconds = /^\d+$/.test(value)
            ? Number(value)
            : Math.ceil((Date.parse(value) - Date.now()) / 1000)
          if (Number.isSafeInteger(seconds) && seconds > 0) {
            startCountdown(seconds)
            return
          }
        }
        if (error.status === undefined) {
          missingSessionMessage =
            error.kind === 'timeout' ? t('errors.timeout') : t('errors.connection')
          return confirmSession()
        }
      }
      return showError(t(requestErrorKey(error)))
    }
    if (!signal.aborted) await confirmSession()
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

  return {
    email,
    password,
    emailError,
    passwordError,
    message,
    busy,
    remaining,
    retryCheck,
    signIn,
  }
}
