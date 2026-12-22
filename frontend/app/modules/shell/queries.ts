import { useQuery } from '@tanstack/vue-query'
import type { Ref } from 'vue'
import { safeRead } from '../../shared/query'
import { readVersion } from './requests'

const shellKeys = { version: () => ['shell', 'version'] as const }

export function useVersion(enabled: Ref<boolean>) {
  const query = useQuery({
    queryKey: shellKeys.version(),
    queryFn: ({ signal }) => readVersion(signal),
    enabled,
    staleTime: 60_000,
    gcTime: 600_000,
    ...safeRead,
  })
  return computed(() => (query.isSuccess.value ? query.data.value : undefined))
}
