import { ApiError, retryAfterMs } from '~/shared/api'
import { readTrackingStatus } from './requests'

const deadlines: InjectionKey<Map<string, number>> = Symbol()

export function provideTrackingDeadlines(session: Ref<number>) {
  const pauses = new Map<string, number>()
  provide(deadlines, pauses)
  watch(
    session,
    () => {
      pauses.clear()
    },
    { flush: 'sync' },
  )
}

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(
      () => {
        signal.removeEventListener('abort', cancel)
        resolve()
      },
      Math.min(ms, 2_147_483_647),
    )
    function cancel() {
      clearTimeout(timer)
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', cancel, { once: true })
  })
}

// Both screens read the same endpoint. Remounting either must respect its Retry-After.
export function useTrackingRead(id: string) {
  const pauses = inject(deadlines)
  if (!pauses) throw new Error('Missing tracking deadlines')
  return async (signal: AbortSignal, since?: string) => {
    for (;;) {
      signal.throwIfAborted()
      const remaining = (pauses.get(id) ?? 0) - Date.now()
      if (remaining <= 0) break
      await wait(remaining, signal)
    }
    pauses.delete(id)
    try {
      return await readTrackingStatus(id, signal, since)
    } catch (error) {
      if (
        !signal.aborted &&
        error instanceof ApiError &&
        (error.status === 429 || error.status === 503)
      ) {
        const delay = retryAfterMs(error.retryAfter)
        if (delay) pauses.set(id, Math.max(pauses.get(id) ?? 0, Date.now() + delay))
      }
      throw error
    }
  }
}
