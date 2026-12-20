import { ApiError, retryAfterMs } from './api'

function retryDelay(failures: number, error: Error) {
  const delay = 1000 * 2 ** failures
  return error instanceof ApiError && error.status === 503
    ? Math.max(delay, retryAfterMs(error.retryAfter))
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
