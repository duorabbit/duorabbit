import type { Project } from './project'

const key = 'lastProject'

export function rememberProject(id?: string) {
  if (id) saveRecent([id, ...storedIds()])
  try {
    if (id) localStorage.setItem(key, id)
    else localStorage.removeItem(key)
  } catch {
    // The URL still identifies this tab's project when storage is blocked.
  }
}

export function landingProject(active: Project[]) {
  if (active.length === 1) return active[0]
  try {
    const id = localStorage.getItem(key)
    const project = active.find((project) => project.id === id)
    if (!project && id) rememberProject()
    return project
  } catch {
    return undefined
  }
}

export function clearProjectSelection() {
  saveRecent([])
  rememberProject()
}

const recentKey = 'recentProjects'
const recent = shallowRef<string[]>([])
function storedIds(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return recent.value
  }
}
function saveRecent(ids: string[]) {
  recent.value = [...new Set(ids)].slice(0, 5)
  try {
    if (ids.length) localStorage.setItem(recentKey, JSON.stringify(recent.value))
    else localStorage.removeItem(recentKey)
  } catch {
    // Keep recent visits in this tab when storage is blocked.
  }
}
export function useRecentProjects(active: Ref<Project[] | undefined>) {
  watch(
    active,
    (sites) => {
      if (!sites) return
      try {
        const last = localStorage.getItem(key)
        if (last && !sites.some((site) => site.id === last)) rememberProject()
      } catch {
        // Storage may be blocked.
      }
      const ids = storedIds()
      const available = ids.filter((id) => sites.some((site) => site.id === id))
      if (available.length !== ids.length) saveRecent(available)
      else recent.value = available
    },
    { immediate: true },
  )
  function sync(event: StorageEvent) {
    if (event.key === recentKey) recent.value = storedIds()
  }
  onMounted(() => {
    window.addEventListener('storage', sync)
  })
  onUnmounted(() => {
    window.removeEventListener('storage', sync)
  })
  return computed(() => recent.value.filter((id) => active.value?.some((site) => site.id === id)))
}
