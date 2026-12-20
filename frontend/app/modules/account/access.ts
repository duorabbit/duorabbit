import { useQuery } from '@tanstack/vue-query'
import { api } from '~/shared/api'

export async function checkSession(signal: AbortSignal) {
  const me = await api.GET('/api/me', { signal, cache: 'no-store' })
  if (me.response.status === 401) return { screen: 'login' } as { screen: 'login'; notice?: string }
  if (me.response.status !== 200 || typeof me.data?.email !== 'string' || !me.data.email)
    throw new Error()
  const projects: {
    screen: 'projects'
    user: typeof me.data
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
  const query = useQuery({
    queryKey: ['access'],
    queryFn: ({ signal }) => checkAccess(signal),
    gcTime: 0,
    networkMode: 'always',
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
  const suspended = ref(false)
  function suspend() {
    suspended.value = true
  }
  function resume() {
    void query.refetch()
    suspended.value = false
  }
  onMounted(() => {
    window.addEventListener('pagehide', suspend)
    window.addEventListener('popstate', resume)
    window.addEventListener('pageshow', restore)
  })
  function restore(event: PageTransitionEvent) {
    if (event.persisted) resume()
  }
  onUnmounted(() => {
    window.removeEventListener('pagehide', suspend)
    window.removeEventListener('popstate', resume)
    window.removeEventListener('pageshow', restore)
  })

  const access = computed(() => {
    if (suspended.value || query.isFetching.value) return
    const error = query.error.value
    if (!error) return query.data.value
    if (!navigator.onLine || error.message === 'offline')
      return { screen: 'error', message: 'errors.offline' } as const
    return {
      screen: 'error',
      message: error instanceof TypeError ? 'errors.connection' : 'errors.server',
    } as const
  })
  return { access, retry: resume }
}
