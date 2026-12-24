import { clearProjectOrder, quickAccessLimit, useProjectOrder } from './order'
import { isPersonalSettings } from '~/shared/routes'
import type { useProjects } from './queries'
import type { Project } from './project'

const recentKey = 'recentProjects'
const legacyKey = 'lastProject'
const recent = shallowRef<string[]>([])
function recentIds(ids: unknown[]) {
  return [...new Set(ids.filter((id): id is string => typeof id === 'string'))].slice(
    0,
    quickAccessLimit,
  )
}

let memoryOnly = false
function read(): string[] {
  if (memoryOnly) return recent.value
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    const ids: unknown[] = Array.isArray(saved) ? saved : []
    const last = localStorage.getItem(legacyKey)
    return recentIds([last, ...ids])
  } catch {
    return recent.value
  }
}

function save(ids: string[]) {
  recent.value = ids
  try {
    if (ids.length) localStorage.setItem(recentKey, JSON.stringify(ids))
    else localStorage.removeItem(recentKey)
    localStorage.removeItem(legacyKey)
  } catch {
    // Reading may still succeed and return the previous session’s IDs.
    memoryOnly = true
  }
}

export function landingProject(active: Project[]) {
  if (active.length === 1) return active[0]
  for (const id of read()) {
    const project = active.find((site) => site.id === id)
    if (project) return project
  }
}

let latest = 0
let channel: BroadcastChannel
let pending: { id: string; started: number } | undefined
export function clearProjectSelection() {
  pending = undefined
  save([])
  clearProjectOrder()
}

export function useProjectVisits() {
  const router = useRouter()
  // Only overlapping tabs need to compare navigation starts. Keep timing out of storage.
  channel = new BroadcastChannel('duorabbit-visits')
  channel.onmessage = ({ data }: MessageEvent<unknown>) => {
    if (typeof data === 'number' && Number.isFinite(data)) latest = Math.max(latest, data)
  }
  onUnmounted(() => {
    channel.close()
  })
  let started = performance.timeOrigin
  watch(
    router.currentRoute,
    (route, previous) => {
      if (isPersonalSettings(route.name)) return
      if (previous && isPersonalSettings(previous.name) && route.path !== '/') return
      const id = route.params.id
      if (previous && id && id === previous.params.id) return
      // Home and its redirect are a single navigation. Compare starts across tabs,
      // independently of when the list and detail requests finish.
      if (previous && previous.path !== '/') started = performance.timeOrigin + performance.now()
      pending = typeof id === 'string' ? { id, started } : undefined
    },
    { immediate: true, flush: 'sync' },
  )
}

export function rememberProject(id: string) {
  if (pending?.id !== id) return
  const { started } = pending
  pending = undefined
  if (started < latest) return
  latest = started
  save(recentIds([id, ...read()]))
  if (!memoryOnly) channel.postMessage(started)
}

export function useRecentProjects({
  active,
  isFetching,
  isPaused,
  errorKey,
}: ReturnType<typeof useProjects>) {
  // Keep the rail in its opening order while the switcher follows each visit.
  const opening = shallowRef(read())
  const { ordered, order, begin, reconcile } = useProjectOrder(active, opening, read)
  let requested = performance.timeOrigin + performance.now()
  watch(
    [active, isFetching, isPaused, errorKey],
    ([sites, loading]) => {
      if (loading) {
        begin()
        requested = performance.timeOrigin + performance.now()
        return
      }
      if (!sites || isPaused.value || errorKey.value) return
      reconcile()
      opening.value = opening.value.filter((id) => sites.some((site) => site.id === id))
      const visits = read()
      const ids = visits.filter((id) => sites.some((site) => site.id === id))
      // A project opened since the request began may be absent from this snapshot.
      if (ids.length !== visits.length && latest <= requested) save(ids)
      else recent.value = visits
    },
    { immediate: true },
  )
  function sync(event: StorageEvent) {
    if (event.key === recentKey) recent.value = read()
  }
  onMounted(() => {
    window.addEventListener('storage', sync)
  })
  onUnmounted(() => {
    window.removeEventListener('storage', sync)
  })
  const history = computed(() =>
    recent.value.filter((id) => active.value?.some((site) => site.id === id)),
  )
  const quick = computed(() => ordered(opening.value))
  const switcher = computed(() => ordered(history.value))
  return { recent: history, quick, switcher, order }
}
