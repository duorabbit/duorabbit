import { ApiError, request } from '~/shared/api'

export async function getSetup(signal: AbortSignal) {
  const { data, response } = await request(signal, (api, attempt) =>
    api.GET('/api/setup', { signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 200 || typeof data?.needed !== 'boolean')
    throw new ApiError('unknown', response.status)
  return { needed: data.needed }
}

export async function getMe(signal: AbortSignal) {
  const { data, response } = await request(signal, (api, attempt) =>
    api.GET('/api/me', { signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 200 || typeof data?.email !== 'string' || !data.email.trim())
    throw new ApiError('unknown', response.status)
  return { email: data.email }
}
