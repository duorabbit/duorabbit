import { useQuery, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { getSetup, getMe } from './requests'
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
    void client.cancelQueries({ queryKey: accountKeys.access() })
    clearPrivateData()
    client.setQueryData(accountKeys.access(), { screen: 'login' })
  }
  function clearPrivateData() {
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
          channel.postMessage('signed-out')
        } else if (current.user.email !== previous.user.email) clearPrivateData()
        else if (previous.firstVisit) current.firstVisit = true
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
  return { access, masked, session, endSession, retry: resume }
}
