import { computed } from 'vue'
import { ApiError, requestErrorKey } from '../../shared/api'
import { safeRead } from '../../shared/query'
import { useQuery } from '@tanstack/vue-query'
import { projectKeys } from './keys'
import { listProjects, readProject } from './requests'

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
