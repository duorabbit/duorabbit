import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { api } from '~/shared/api'

export async function checkSession(signal: AbortSignal) {
  const me = await api.GET('/api/me', { signal, cache: 'no-store' })
  if (me.response.status === 401) return { screen: 'login' } as { screen: 'login'; notice?: string }
  if (me.response.status !== 200 || typeof me.data?.email !== 'string' || !me.data.email)
    throw new Error()
  const projects: {
    screen: 'projects'
    user: NonNullable<typeof me.data>
    firstVisit?: boolean
    notice?: string
  } = { screen: 'projects', user: me.data }
  return projects
}

export async function checkAccess(signal: AbortSignal) {
  if (!navigator.onLine) throw new Error('offline')
  const setup = await api.GET('/api/setup', { signal })
  if (setup.data?.needed === true) return { screen: 'setup' } as const
  if (setup.data?.needed !== false) throw new Error()
  return checkSession(signal)
}

export function useAccess() {
  const client = useQueryClient()
  const channel = new BroadcastChannel('duorabbit-session')
  const session = ref(0)
  function endSession() {
    clearSession()
    channel.postMessage('signed-out')
  }
  channel.onmessage = ({ data }) => {
    if (data === 'signed-out') clearSession()
  }
  function clearSession() {
    void client.cancelQueries({ queryKey: ['access'] })
    clearPrivateData()
    client.setQueryData(['access'], { screen: 'login' })
  }
  function clearPrivateData() {
    // Remount even an open login form to abort a pending confirmation.
    session.value++
    client.removeQueries({ predicate: (query) => query.queryKey[0] !== 'access' })
  }
  const query = useQuery({
    queryKey: ['access'],
    queryFn: async ({ signal }) => {
      const previous = client.getQueryData<Awaited<ReturnType<typeof checkAccess>>>(['access'])
      const current = await checkAccess(signal)
      signal.throwIfAborted()
      if (previous?.screen === 'projects') {
        if (current.screen !== 'projects') {
          clearPrivateData()
          channel.postMessage('signed-out')
        } else if (current.user.email !== previous.user.email) clearPrivateData()
        else if (previous.firstVisit) current.firstVisit = true
      }
      return current
    },
    gcTime: 0,
    networkMode: 'always',
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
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
    if (!navigator.onLine || error.message === 'offline')
      return { screen: 'error', message: 'errors.offline' } as const
    return {
      screen: 'error',
      message: error instanceof TypeError ? 'errors.connection' : 'errors.server',
    } as const
  })
  return { access, masked, session, endSession, retry: resume }
}
