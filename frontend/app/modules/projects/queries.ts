import { computed } from 'vue'
import { requestErrorKey } from '../../shared/api'
import { safeRead } from '../../shared/query'
import { useQuery } from '@tanstack/vue-query'
import { projectKeys } from './keys'
import { listProjects } from './requests'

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
  return { data, isFetching, isPaused, errorKey, refetch }
}
