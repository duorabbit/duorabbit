import type { components } from '~/contract.gen'
import { ApiError, request } from '../../shared/api'
import { isProject, type Project } from './project'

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
