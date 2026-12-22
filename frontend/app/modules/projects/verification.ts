import { useQueryClient } from '@tanstack/vue-query'
import { ApiError, retryAfterMs } from '~/shared/api'
import { safeRead } from '~/shared/query'
import { projectKeys } from './keys'
import { useTrackingRead } from './tracking'

export function useVerification(id: string, active: () => boolean) {
  const readStatus = useTrackingRead(id)
  const client = useQueryClient()
  const since = ref<string>()
  const newest = ref<string>()
  const latestView = shallowRef<Awaited<ReturnType<typeof readStatus>>['last_pageview']>()
  const received = computed(() => !!newest.value)
  const checked = ref(false)
  const view = computed(() => (checked.value ? latestView.value : undefined))
  const delayed = ref(false)
  let diagnosis: number | undefined
  const paused = ref(false)
  let pause: number | undefined
  onScopeDispose(() => {
    clearTimeout(diagnosis)
    clearTimeout(pause)
  })
  const failed = ref(false)
  // Hiding the tab cancels the query, but must not reset its retry budget or deadline.
  let failures = 0
  let retryAt = 0
  function checkPause() {
    const remaining = retryAt - Date.now()
    paused.value = remaining > 0
    if (paused.value) pause = window.setTimeout(checkPause, Math.min(remaining, 2_147_483_647))
  }
  function retry() {
    if (paused.value) return
    failures = 0
    failed.value = false
  }
  watch(active, (visible) => {
    if (!visible) checked.value = false
  })
  watch(
    () => active() && !failed.value,
    (visible, _, cleanup) => {
      if (!visible) return
      let stopped = false
      let timer: number | undefined
      let key = projectKeys.tracking(id)
      cleanup(() => {
        stopped = true
        clearTimeout(timer)
        client.removeQueries({ queryKey: key, exact: true })
      })
      async function read() {
        const boundary = since.value
        key = projectKeys.tracking(id, boundary)
        try {
          const status = await client.query({
            queryKey: key,
            queryFn: ({ signal }) => readStatus(signal, boundary),
            staleTime: 0,
            gcTime: 0,
            networkMode: 'online',
            retry: false,
          })
          if (stopped) return
          failures = 0
          checked.value = true
          const latest = status.last_pageview
          if (!boundary) {
            since.value = status.server_time
            diagnosis = window.setTimeout(() => (delayed.value = true), 120000)
          } else if (latest && latest.time > (newest.value ?? boundary)) {
            clearTimeout(diagnosis)
            delayed.value = false
            newest.value = latest.time
            latestView.value = latest
          } else if (!latest && received.value) latestView.value = undefined
          timer = window.setTimeout(() => void read(), delayed.value ? 10000 : 3000)
        } catch (error) {
          if (stopped) return
          if (error instanceof ApiError && safeRead.retry(failures, error)) {
            const delay = safeRead.retryDelay(failures, error)
            failures++
            retryAt = Date.now() + delay
            timer = window.setTimeout(() => void read(), delay)
            return
          }
          if (error instanceof ApiError && (error.status === 429 || error.status === 503)) {
            retryAt = Date.now() + retryAfterMs(error.retryAfter)
            checkPause()
          }
          failed.value = true
          if (error instanceof ApiError && error.status === 404) {
            void client.invalidateQueries({ queryKey: projectKeys.detail(id) })
            void client.invalidateQueries({ queryKey: projectKeys.list() })
          }
        }
      }
      const remaining = retryAt - Date.now()
      if (remaining > 0) timer = window.setTimeout(() => void read(), remaining)
      else void read()
    },
    { immediate: true },
  )
  return { since, received, view, failed, newest, delayed, retry, paused }
}
