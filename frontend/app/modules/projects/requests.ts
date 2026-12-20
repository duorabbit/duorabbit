import { ApiError, request } from '../../shared/api'
import { isProject, type Project } from './project'

export async function listProjects(signal: AbortSignal): Promise<Project[]> {
  const { data, response } = await request(signal, (api, attempt) =>
    api.GET('/api/projects', { signal: attempt, cache: 'no-store' }),
  )
  if (response.status !== 200 || !Array.isArray(data) || !data.every(isProject))
    throw new ApiError('unknown', response.status)
  return data.filter((project) => project.delete_at === undefined)
}
