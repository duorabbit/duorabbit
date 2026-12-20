import { useQuery } from '@tanstack/vue-query'
import { projectKeys } from './keys'
import { listProjects } from './requests'

export function useProjects() {
  return useQuery({
    queryKey: projectKeys.list(),
    queryFn: ({ signal }) => listProjects(signal),
    staleTime: 60_000,
    gcTime: 600_000,
    retry: false,
    networkMode: 'always',
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
}
