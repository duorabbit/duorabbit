import { ApiError } from '~/shared/api'
import { t } from '~/shared/i18n'
import { checkSession, useSessionActions } from './access'
import { logout } from './requests'

export function useLogout() {
  const session = useSessionActions()
  const busy = ref(false)
  const message = ref('')
  const controller = new AbortController()
  const { signal } = controller
  onBeforeUnmount(() => {
    controller.abort()
  })

  async function signOut() {
    if (busy.value) return
    if (!navigator.onLine) {
      message.value = t('errors.offline')
      return
    }
    busy.value = true
    message.value = ''
    try {
      await logout(signal)
      if (!signal.aborted) session.logout()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      )
        return
      if (error instanceof ApiError && error.kind === 'forbidden') {
        message.value = t('errors.forbidden')
        return
      }
      // The server may have ended the session before the response was lost.
      const access = await checkSession(signal).catch(() => undefined)
      if (signal.aborted) return
      if (access?.screen === 'login') session.logout()
      else message.value = t('errors.signOut')
    } finally {
      busy.value = false
    }
  }
  return { busy, message, signOut }
}
