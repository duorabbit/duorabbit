import type { components } from '~/contract.gen'
import { ApiError, request } from '../../shared/api'
import { isProject, type Project } from './project'

export function skipWriteVerification(signal: AbortSignal, error: unknown) {
  return (
    signal.aborted ||
    (error instanceof ApiError &&
      error.status !== undefined &&
      error.status >= 400 &&
      error.status < 500)
  )
}

export async function listProjects(signal: AbortSignal): Promise<Project[]> {
  const { data, response } = await request(signal, (api, attempt) =>
    api.GET('/api/projects', { signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 200 || !Array.isArray(data) || !data.every(isProject))
    throw new ApiError('unknown', response.status)
  return data
}

export async function createProject(
  body: components['schemas']['ProjectSettings'],
  signal: AbortSignal,
) {
  const { data, response } = await request(signal, (api, attempt) =>
    api.POST('/api/projects', { body, signal: attempt }),
  )
  if (response.status !== 201 || !isProject(data)) throw new ApiError('unknown', response.status)
  return data
}

export async function readProject(id: string, signal: AbortSignal) {
  const { data, response } = await request(signal, (api, attempt) =>
    api.GET('/api/projects/{id}', { params: { path: { id } }, signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 200 || !isProject(data) || data.id !== id)
    throw new ApiError('unknown', response.status)
  return data
}

export async function replaceProject(
  id: string,
  body: components['schemas']['ProjectSettings'],
  signal: AbortSignal,
) {
  const { data, response } = await request(signal, (api, attempt) =>
    api.PUT('/api/projects/{id}', { params: { path: { id } }, body, signal: attempt }),
  )
  if (response.status !== 200 || !isProject(data) || data.id !== id)
    throw new ApiError('unknown', response.status)
  return data
}

const picturePath = '/api/projects/{id}/picture'

export async function writePicture(id: string, file: Blob | null, signal: AbortSignal) {
  const params = { path: { id } }
  const { response } = file
    ? await request(signal, (api, attempt) =>
        api.PUT(picturePath, {
          params,
          signal: attempt,
          headers: { 'Content-Type': file.type },
          // OpenAPI models binary data as a string. The serializer sends the Blob unchanged.
          body: file as unknown as string,
          bodySerializer: () => file,
        }),
      )
    : await request(signal, (api, attempt) => api.DELETE(picturePath, { params, signal: attempt }))
  if (response.status !== 204) throw new ApiError('unknown', response.status)
}

export async function readPicture(id: string, signal: AbortSignal) {
  const { data, response } = await request(signal, (api, attempt) =>
    api.GET(picturePath, {
      params: { path: { id } },
      parseAs: 'blob',
      signal: attempt,
      cache: 'no-store',
    }),
  )
  if (
    response.status !== 200 ||
    !(data instanceof Blob) ||
    !data.size ||
    !['image/png', 'image/jpeg', 'image/webp'].includes(data.type)
  )
    throw new ApiError('unknown', response.status)
  return data
}

export async function changeTrash(id: string, restore: boolean, signal: AbortSignal) {
  const { data, response } = await request(signal, (api, attempt) => {
    const options = { params: { path: { id } }, signal: attempt }
    return restore
      ? api.POST('/api/projects/{id}/restore', options)
      : api.DELETE('/api/projects/{id}', options)
  })
  if (response.status !== 200 || !isProject(data) || data.id !== id || !!data.delete_at === restore)
    throw new ApiError('unknown', response.status)
  return data
}

export async function eraseProject(id: string, signal: AbortSignal) {
  const { response } = await request(signal, (api, attempt) =>
    api.POST('/api/projects/{id}/erase', { params: { path: { id } }, signal: attempt }),
  )
  if (response.status !== 204) throw new ApiError('unknown', response.status)
}

function trackingTime(value: unknown) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(value) &&
    Number.isFinite(Date.parse(value))
  )
}

function validPageview(view: unknown) {
  return (
    !!view &&
    typeof view === 'object' &&
    'host' in view &&
    typeof view.host === 'string' &&
    !!view.host &&
    'time' in view &&
    trackingTime(view.time)
  )
}

export async function readTrackingStatus(id: string, signal: AbortSignal, since?: string) {
  const { data, response } = await request(signal, (api, attempt) =>
    api.GET('/api/projects/{id}/tracking-status', {
      params: { path: { id }, query: { since } },
      signal: attempt,
      cache: 'no-store',
    }),
  )
  const view = data?.last_pageview
  if (
    response.status !== 200 ||
    !data ||
    !trackingTime(data.server_time) ||
    (since === undefined && typeof data.has_pageviews !== 'boolean') ||
    (view !== undefined && (!validPageview(view) || data.has_pageviews === false))
  )
    throw new ApiError('unknown', response.status)
  return data
}
