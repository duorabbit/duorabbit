import { ApiError } from '~/shared/api'
import { accountError, t } from '~/shared/i18n'
import { useSessionActions } from './access'
import { changePassword } from './requests'

export function usePasswordChange() {
  const session = useSessionActions()
  const changed = ref(session.takePasswordNotice())
  const current = ref('')
  const next = ref('')
  const repeat = ref('')
  const currentField = useTemplateRef<{ focus(): void }>('currentField')
  const nextField = useTemplateRef<{ focus(): void }>('nextField')
  const repeatField = useTemplateRef<{ focus(): void }>('repeatField')
  const currentError = ref('')
  const nextError = ref('')
  const mismatch = ref('')
  const message = ref('')
  const formError = useTemplateRef<HTMLElement>('formError')
  function showError(text: string) {
    message.value = text
    void nextTick(() => formError.value?.focus())
  }
  const busy = ref(false)
  const controller = new AbortController()
  const { signal } = controller
  onBeforeUnmount(() => {
    controller.abort()
  })
  onBeforeRouteLeave((to) => to.name === 'login' || !busy.value)
  watch([next, repeat], () => {
    mismatch.value = ''
  })
  async function submit() {
    if (busy.value) return
    currentError.value = nextError.value = message.value = ''
    changed.value = false
    if (next.value !== repeat.value) {
      mismatch.value = t('errors.mismatch')
      await nextTick()
      repeatField.value?.focus()
      return
    }
    if (!navigator.onLine) {
      showError(t('errors.offline'))
      return
    }
    busy.value = true
    try {
      await changePassword({ current_password: current.value, new_password: next.value }, signal)
      if (!signal.aborted) session.passwordChanged()
    } catch (error) {
      if (signal.aborted) return
      if (!(error instanceof ApiError) || !error.status) {
        showError(t('errors.passwordUnknown'))
        return
      }
      const code = error.code
      if (code === 'wrong_password') {
        currentError.value = accountError(code)
        currentField.value?.focus()
      } else if (
        code === 'invalid_password' ||
        code === 'weak_password' ||
        code === 'same_password'
      ) {
        nextError.value = accountError(code)
        nextField.value?.focus()
      } else showError(accountError(code))
    } finally {
      busy.value = false
    }
  }
  return {
    current,
    next,
    repeat,
    currentError,
    nextError,
    mismatch,
    submit,
    busy,
    changed,
    message,
  }
}
