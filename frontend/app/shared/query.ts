import { ApiError } from './api'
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

function retryDelay(failures: number, error: Error) {
  const delay = 1000 * 2 ** failures
  if (!(error instanceof ApiError) || error.status !== 503 || !error.retryAfter) return delay
  const value = error.retryAfter
  if (/^\d+$/.test(value)) return Math.max(delay, Number(value) * 1000)
  // Date.parse also accepts non-HTTP dates and normalizes invalid calendar days.
  const date = new Date(value)
  return date.toUTCString() === value && Number.isFinite(date.getTime())
    ? Math.max(delay, date.getTime() - Date.now())
    : delay
}

export const safeRead = {
  retry(failures: number, error: Error) {
    // Larger delays overflow browser timers and would retry immediately.
    return (
      failures < 2 &&
      error instanceof ApiError &&
      (error.kind === 'network' ||
        error.kind === 'offline' ||
        error.status === 502 ||
        error.status === 503 ||
        error.status === 504) &&
      retryDelay(failures, error) <= 2_147_483_647
    )
  },
  retryDelay,
}
