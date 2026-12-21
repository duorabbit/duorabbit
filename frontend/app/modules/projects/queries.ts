import { computed } from 'vue'
import { ApiError, requestErrorKey } from '../../shared/api'
import { safeRead } from '../../shared/query'
import { useQuery } from '@tanstack/vue-query'
import { projectKeys } from './keys'
import type { Project } from './project'
import { listProjects, readProject, readPicture } from './requests'

export function useProjects() {
  const query = useQuery({
    queryKey: projectKeys.list(),
    queryFn: ({ signal }) => listProjects(signal),
    staleTime: 60_000,
    gcTime: 600_000,
    ...safeRead,
    networkMode: 'online',
    refetchOnReconnect: (query) => query.state.status !== 'error',
    refetchOnWindowFocus: false,
  })
  const { data, isFetching, isPaused, error, refetch } = query
  const errorKey = computed(() => error.value && requestErrorKey(error.value))
  const active = computed(() => data.value?.filter((project) => !project.delete_at))
  const trash = computed(() => data.value?.filter((project) => project.delete_at))
  return { active, trash, isFetching, isPaused, errorKey, refetch }
}

export function useProject(id: string) {
  const { data, isFetching, isPaused, error, refetch } = useQuery({
    queryKey: projectKeys.detail(id),
    queryFn: ({ signal }) => readProject(id, signal),
    staleTime: 300_000,
    gcTime: 900_000,
    ...safeRead,
    networkMode: 'online',
    refetchOnReconnect: (query) => query.state.status !== 'error',
    refetchOnWindowFocus: false,
  })
  const errorKey = computed(() => error.value && requestErrorKey(error.value))
  const missing = computed(
    () =>
      error.value instanceof ApiError &&
      error.value.status === 404 &&
      error.value.code === 'project_not_found',
  )
  return { missing, data, isFetching, isPaused, errorKey, refetch }
}

export function usePicture(project: () => Pick<Project, 'id' | 'has_picture'>) {
  const { data } = useQuery({
    queryKey: computed(() => projectKeys.picture(project().id)),
    enabled: () => project().has_picture,
    queryFn: ({ signal, queryKey }) => readPicture(queryKey[2], signal),
    staleTime: 1_800_000,
    gcTime: 3_600_000,
    ...safeRead,
    refetchOnWindowFocus: false,
  })
  const url = ref('')
  watchEffect((cleanup) => {
    const file = data.value
    if (!file || !project().has_picture) {
      url.value = ''
      return
    }
    const src = URL.createObjectURL(file)
    url.value = src
    cleanup(() => {
      URL.revokeObjectURL(src)
    })
  })
  return url
}
