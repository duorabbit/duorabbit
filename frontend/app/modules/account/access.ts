import { onlineManager, useQuery, useQueryClient } from '@tanstack/vue-query'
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

const actions: InjectionKey<{
  confirm: (access: Session, source?: 'registration' | 'existing') => void
  passwordChanged: () => void
  takePasswordNotice: () => boolean
  logout: () => void
}> = Symbol()

export function useSessionActions() {
  const session = inject(actions)
  if (!session) throw new Error('Missing session provider')
  return session
}

export function useAccess(
  enabled: () => boolean,
  onRegistered: () => void,
  onGenerationChange: () => void,
) {
  const client = useQueryClient()
  const session = ref(0)
  let changed = false
  let setupNotice: string | undefined
  const channel = coordinateSession((generationChanged) => {
    if (generationChanged) onGenerationChange()
    reset(setupNotice)
    void client.resetQueries({ queryKey: accountKeys.access() })
  }, clearSession)
  let controller = createSessionController()
  function createSessionController() {
    const next = new AbortController()
    bindSession(next.signal, () => {
      endSession(true)
    })
    return next
  }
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
  function reset(notice?: string) {
    changed = false
    setupNotice = notice
    waiting.value = false
    void client.cancelQueries({ queryKey: accountKeys.access() })
    clearPrivateData()
  }
  provide(actions, {
    confirm(access, source) {
      if (access.screen === 'projects') {
        reset(source === 'existing' ? access.notice : undefined)
        // The tab that created the owner will announce the login and trigger a fresh check.
        if (source !== 'existing') channel.login()
        if (source === 'registration') onRegistered()
      }
      client.setQueryData(accountKeys.access(), access)
    },
    passwordChanged() {
      onGenerationChange()
      reset()
      changed = true
      channel.login()
    },
    takePasswordNotice() {
      const show = changed
      changed = false
      return show
    },
    logout: () => {
      endSession(false)
    },
  })
  function clearPrivateData() {
    controller.abort()
    controller = createSessionController()
    client.getMutationCache().clear()
    // Remount even an open login form to abort a pending confirmation.
    session.value++
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== accountKeys.all[0] })
  }
  const query = useQuery({
    enabled,
    queryKey: accountKeys.access(),
    staleTime: 0,
    gcTime: 0,
    networkMode: 'always',
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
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
        }
      }
      if (setupNotice && current.screen === 'projects') current.notice = setupNotice
      setupNotice = undefined
      return current
    },
  })
  const online = ref(navigator.onLine)
  const hidden = ref(document.hidden)
  const suspended = ref(false)
  const waiting = ref(false)
  // Keep forms mounted across history checks so drafts and countdowns survive.
  const masked = computed(
    () =>
      !!query.data.value &&
      (suspended.value ||
        query.isFetching.value ||
        query.isError.value ||
        (query.data.value.screen === 'projects' && (hidden.value || waiting.value))),
  )
  // Reconnecting must not resume stale reads or paused retries before access is verified.
  onlineManager.setEventListener((setOnline) =>
    watchEffect(() => {
      setOnline(online.value && !masked.value && query.data.value?.screen === 'projects')
    }),
  )
  function connectivityChanged() {
    online.value = navigator.onLine
    if (online.value && waiting.value) resume()
  }
  function visibilityChanged() {
    hidden.value = document.hidden
    if (query.data.value?.screen !== 'projects') return
    // A pending check belongs to the previous visit and cannot authorize the next one.
    if (hidden.value) void client.cancelQueries({ queryKey: accountKeys.access() })
    else resume()
  }
  function suspend() {
    suspended.value = true
    void client.cancelQueries({ queryKey: accountKeys.access() })
  }
  function historyChanged() {
    // A previous entry's pending response cannot authorize this visit.
    if (query.isFetching.value) void client.cancelQueries({ queryKey: accountKeys.access() })
    resume()
  }
  function resume() {
    suspended.value = false
    if (hidden.value || query.isError.value || query.isFetching.value) return
    waiting.value = !navigator.onLine
    if (!waiting.value) retry()
  }
  function retry() {
    if (enabled()) void query.refetch({ cancelRefetch: false })
  }
  onMounted(() => {
    window.addEventListener('online', connectivityChanged)
    window.addEventListener('offline', connectivityChanged)
    document.addEventListener('visibilitychange', visibilityChanged)
    window.addEventListener('pagehide', suspend)
    window.addEventListener('popstate', historyChanged)
    window.addEventListener('pageshow', restore)
  })
  function restore(event: PageTransitionEvent) {
    if (event.persisted) resume()
  }
  onUnmounted(() => {
    controller.abort()
    channel.close()
    window.removeEventListener('online', connectivityChanged)
    window.removeEventListener('offline', connectivityChanged)
    document.removeEventListener('visibilitychange', visibilityChanged)
    window.removeEventListener('pagehide', suspend)
    window.removeEventListener('popstate', historyChanged)
    window.removeEventListener('pageshow', restore)
  })

  const error = computed(() =>
    query.isError.value && !query.isFetching.value ? requestErrorKey(query.error.value) : undefined,
  )
  return { access: query.data, masked, session, retry, online, error }
}
