import type { components } from '~/contract.gen'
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

type Credentials = components['schemas']['Credentials']

export async function login(body: Credentials, signal: AbortSignal) {
  const { response } = await request(signal, (api, attempt) =>
    api.POST('/api/login', { body, signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 200) throw new ApiError('unknown', response.status)
}

export async function registerOwner(body: Credentials, signal: AbortSignal) {
  const { response } = await request(signal, (api, attempt) =>
    api.POST('/api/setup', { body, signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 201) throw new ApiError('unknown', response.status)
}

export async function logout(signal: AbortSignal) {
  const { response } = await request(signal, (api, attempt) =>
    api.POST('/api/logout', { signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 204) throw new ApiError('unknown', response.status)
}

export async function changePassword(
  body: components['schemas']['PasswordChange'],
  signal: AbortSignal,
) {
  const { response } = await request(signal, (api, attempt) =>
    api.POST('/api/password', { body, signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 204) throw new ApiError('unknown', response.status)
}
