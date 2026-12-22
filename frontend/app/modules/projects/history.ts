import { useQuery } from '@tanstack/vue-query'
import { safeRead } from '~/shared/query'
import { projectKeys } from './keys'
import { useTrackingRead } from './tracking'

// The server may know a newer time zone than the browser.
function calendar(timeZone: string) {
  try {
    return new Intl.DateTimeFormat('en', { timeZone })
  } catch {
    return new Intl.DateTimeFormat('en', { timeZone: 'UTC' })
  }
}

// Search for the change of local date. A DST transition can skip midnight.
function untilTomorrow(now: number, format: Intl.DateTimeFormat) {
  const today = format.format(now)
  let low = now
  let high = now + 48 * 3600_000
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2)
    if (format.format(middle) === today) low = middle
    else high = middle
  }
  return high - now
}

export function displayZone(name: string) {
  return calendar(name).resolvedOptions().timeZone === 'UTC' ? 'UTC' : name
}

export function useTrackingHistory(id: string, zone: () => string | undefined) {
  const readStatus = useTrackingRead(id)
  const { data, isFetching, isPaused, error, refetch } = useQuery({
    queryKey: computed(() => [...projectKeys.tracking(id), zone()]),
    queryFn: ({ signal }) => readStatus(signal),
    enabled: () => !!zone(),
    staleTime: 0,
    gcTime: 0,
    ...safeRead,
    networkMode: 'online',
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const history = computed(() =>
    zone() && !isFetching.value && !isPaused.value && !error.value ? data.value : undefined,
  )
  const age = ref(0)
  const timeZone = computed(() => displayZone(zone() ?? 'UTC'))
  watch(
    history,
    (status, _, cleanup) => {
      if (!status) return
      const now = Date.parse(status.server_time)
      const midnight = window.setTimeout(
        () => void refetch(),
        untilTomorrow(now, calendar(timeZone.value)),
      )
      let tick: number | undefined
      if (status.last_pageview) {
        const start = Date.now()
        const elapsed = now - Date.parse(status.last_pageview.time)
        function updateAge() {
          age.value = Math.max(0, elapsed + Date.now() - start)
          tick = window.setTimeout(updateAge, 60000 - (age.value % 60000))
        }
        updateAge()
      }
      cleanup(() => {
        clearTimeout(midnight)
        clearTimeout(tick)
      })
    },
    { immediate: true },
  )
  return { history, age, timeZone, refetch, error }
}
