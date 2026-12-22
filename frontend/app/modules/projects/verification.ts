import { useQueryClient } from '@tanstack/vue-query'
import { ApiError } from '~/shared/api'
import { safeRead } from '~/shared/query'
import { projectKeys } from './keys'
import { readTrackingStatus } from './requests'

export function useVerification(id: string, active: () => boolean) {
  const client = useQueryClient()
  const since = ref<string>()
  const newest = ref<string>()
  const latestView = shallowRef<Awaited<ReturnType<typeof readTrackingStatus>>['last_pageview']>()
  const received = computed(() => !!newest.value)
  const checked = ref(false)
  const view = computed(() => (checked.value ? latestView.value : undefined))
  const failed = ref(false)
  watch(
    active,
    (visible, _, cleanup) => {
      if (!visible || failed.value) return
      let stopped = false
      let timer: number | undefined
      let key = projectKeys.tracking(id)
      cleanup(() => {
        checked.value = false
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
            queryFn: ({ signal }) => readTrackingStatus(id, signal, boundary),
            staleTime: 0,
            gcTime: 0,
            networkMode: 'online',
            ...safeRead,
          })
          if (stopped) return
          checked.value = true
          const latest = status.last_pageview
          if (!boundary) since.value = status.server_time
          else if (latest && latest.time > (newest.value ?? boundary)) {
            newest.value = latest.time
            latestView.value = latest
          } else if (!latest && received.value) latestView.value = undefined
          timer = window.setTimeout(() => void read(), 3000)
        } catch (error) {
          if (stopped) return
          failed.value = true
          if (error instanceof ApiError && error.status === 404) {
            void client.invalidateQueries({ queryKey: projectKeys.detail(id) })
            void client.invalidateQueries({ queryKey: projectKeys.list() })
          }
        }
      }
      void read()
    },
    { immediate: true },
  )
  return { since, received, view, failed, newest }
}
