import { QueryClient } from '@tanstack/vue-query'

export function createQueryClient() {
  const client = new QueryClient()
  client.setQueryDefaults(['access'], {
    staleTime: 0,
    gcTime: 0,
    networkMode: 'always',
    retry: false,
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
  })
  return client
}
