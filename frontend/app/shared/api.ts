import createClient from 'openapi-fetch'
import type { paths } from '~/contract.gen'
export const api = createClient<paths>()

export function requestErrorKey(error: unknown) {
  if (!navigator.onLine || (error instanceof Error && error.message === 'offline'))
    return 'errors.offline' as const
  return error instanceof TypeError ? ('errors.connection' as const) : ('errors.server' as const)
}
