import { ApiError, request } from '../../shared/api'

export async function readVersion(signal: AbortSignal) {
  const { data, response } = await request(signal, (api, attempt) =>
    api.GET('/api/version', { signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 200 || typeof data?.version !== 'string' || !data.version.trim())
    throw new ApiError('unknown', response.status)
  return data.version
}
