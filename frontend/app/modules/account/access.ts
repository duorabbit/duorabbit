import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey, bindSession } from '~/shared/api'
import { getSetup, getMe } from './requests'
import { t } from '~/shared/i18n'
import { coordinateSession } from './generation'
import { accountKeys } from './keys'

type Session =
  | { screen: 'login'; notice?: string }
  | {
      screen: 'projects'
      user: Awaited<ReturnType<typeof getMe>>
      firstVisit?: boolean
      notice?: string
    }

export async function checkSession(signal: AbortSignal): Promise<Session> {
  try {
    return { screen: 'projects', user: await getMe(signal) }
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'unauthorized') return { screen: 'login' }
    throw error
  }
}

export async function checkAccess(signal: AbortSignal) {
  const setup = await getSetup(signal)
  if (setup.needed) return { screen: 'setup' } as const
  return checkSession(signal)
}

const actions: InjectionKey<{ confirm: (access: Session) => void; logout: () => void }> = Symbol()

export function useSessionActions() {
  const session = inject(actions)
  if (!session) throw new Error('Missing session provider')
  return session
}

export function useAccess() {
  const client = useQueryClient()
  const session = ref(0)
  const channel = coordinateSession(() => {
    reset()
    void client.resetQueries({ queryKey: accountKeys.access() })
  }, clearSession)
  let controller = new AbortController()
  bindSession(controller.signal, () => {
    endSession(true)
  })
  function endSession(expired: boolean) {
    channel.logout(expired)
    clearSession(expired)
  }
  function clearSession(expired: boolean) {
    reset()
    client.setQueryData(accountKeys.access(), {
      screen: 'login',
      notice: expired ? t('account.expired') : undefined,
    })
  }
  function reset() {
    void client.cancelQueries({ queryKey: accountKeys.access() })
    clearPrivateData()
  }
  provide(actions, {
    confirm(access) {
      if (access.screen === 'projects') {
        reset()
        channel.login()
      }
      client.setQueryData(accountKeys.access(), access)
    },
    logout: () => {
      endSession(false)
    },
  })
  function clearPrivateData() {
    controller.abort()
    controller = new AbortController()
    bindSession(controller.signal, () => {
      endSession(true)
    })
    client.getMutationCache().clear()
    // Remount even an open login form to abort a pending confirmation.
    session.value++
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== accountKeys.all[0] })
  }
  const query = useQuery({
    queryKey: accountKeys.access(),
    queryFn: async ({ signal }) => {
      const previous = client.getQueryData<Awaited<ReturnType<typeof checkAccess>>>(
        accountKeys.access(),
      )
      const current = await checkAccess(signal)
      signal.throwIfAborted()
      if (previous?.screen === 'projects') {
        if (current.screen !== 'projects') {
          clearPrivateData()
          channel.logout(true)
          if (current.screen === 'login') current.notice = t('account.expired')
        } else if (current.user.email !== previous.user.email) {
          clearPrivateData()
          channel.login()
        } else if (previous.firstVisit) current.firstVisit = true
      }
      return current
    },
  })
  const hidden = ref(document.hidden)
  const suspended = ref(false)
  const masked = computed(
    () => query.data.value?.screen === 'projects' && (hidden.value || query.isFetching.value),
  )
  function visibilityChanged() {
    hidden.value = document.hidden
    if (!hidden.value && query.data.value?.screen === 'projects') resume()
  }
  function suspend() {
    suspended.value = true
  }
  function resume() {
    void query.refetch()
    suspended.value = false
  }
  onMounted(() => {
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('pagehide', suspend)
    window.addEventListener('popstate', resume)
    window.addEventListener('pageshow', restore)
  })
  function restore(event: PageTransitionEvent) {
    if (event.persisted) resume()
  }
  onUnmounted(() => {
    controller.abort()
    channel.close()
    document.removeEventListener('visibilitychange', visibilityChanged)
    window.removeEventListener('pagehide', suspend)
    window.removeEventListener('popstate', resume)
    window.removeEventListener('pageshow', restore)
  })

  const access = computed(() => {
    if (suspended.value || (query.isFetching.value && !masked.value)) return
    const error = query.error.value
    if (!error) return query.data.value
    return { screen: 'error', message: requestErrorKey(error) } as const
  })
  return { access, masked, session, retry: resume }
}
