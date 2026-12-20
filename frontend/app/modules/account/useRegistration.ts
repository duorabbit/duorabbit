import { useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { accountError, t } from '~/shared/i18n'
import { accountKeys } from './keys'
import { checkAccess, checkSession } from './access'
import { registerOwner } from './requests'

export function useRegistration() {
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
    password.value = ''
  })

  const phase = ref<'form' | 'created' | 'existing' | 'unknown'>('form')

  let unconfirmedMessage = ''

  async function register() {
    try {
      await registerOwner({ email: email.value, password: password.value }, signal)
      phase.value = 'created'
    } catch (error) {
      if (!(error instanceof ApiError)) throw error
      // Without a response the server may already have created the owner.
      if (error.status === undefined) {
        unconfirmedMessage = error.kind === 'timeout' ? t('errors.timeout') : t('errors.connection')
        phase.value = 'unknown'
        return
      }
      const code = error.code
      if (code === 'already_set_up') phase.value = 'existing'
      else if (code === 'invalid_email') emailError.value = accountError(code)
      else if (code === 'invalid_password' || code === 'weak_password')
        passwordError.value = accountError(code)
      else throw error
    }
    if (phase.value !== 'form') password.value = ''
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
        message.value = unconfirmedMessage
        return
      }
      password.value = ''
      if (phase.value === 'existing') access.notice = t('account.alreadySetUp')
      else if (phase.value === 'created' && access.screen === 'login')
        access.notice = t('account.createdWithoutSession')
      else if (access.screen === 'projects') access.firstVisit = true
      client.setQueryData(accountKeys.access(), access)
    } catch (error) {
      if (!signal.aborted) message.value = t(requestErrorKey(error))
    } finally {
      busy.value = false
      await nextTick()
      if (emailError.value) emailField.value?.focus()
      else if (passwordError.value) passwordField.value?.focus()
      else alert.value?.focus()
    }
  }

  return { email, password, emailError, passwordError, message, busy, phase, submit }
}
