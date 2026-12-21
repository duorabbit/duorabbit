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
  const mismatch = ref('')
  const message = ref('')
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
    message.value = ''
    changed.value = false
    if (next.value !== repeat.value) {
      mismatch.value = t('errors.mismatch')
      return
    }
    busy.value = true
    try {
      await changePassword({ current_password: current.value, new_password: next.value }, signal)
      if (!signal.aborted) session.passwordChanged()
    } catch (error) {
      if (signal.aborted) return
      message.value =
        error instanceof ApiError && error.status
          ? accountError(error.code)
          : t('errors.passwordUnknown')
    } finally {
      busy.value = false
    }
  }
  return { current, next, repeat, mismatch, submit, busy, changed, message }
}
