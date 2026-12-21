import type { Project } from './project'
import { projectKeys } from './keys'
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { useProjects } from './queries'
import { createProject } from './requests'
import { changes } from './update'

class UnconfirmedCreation extends Error {}

export function creationError(error: unknown) {
  if (error instanceof UnconfirmedCreation)
    return { uncertain: true, message: 'projects.uncertain' } as const
  if (error instanceof ApiError) {
    const code = error.code
    if (
      code === 'invalid_description' ||
      code === 'invalid_name' ||
      code === 'invalid_time_zone' ||
      code === 'invalid_domain' ||
      code === 'too_many_domains'
    )
      return { code }
  }
  return { message: requestErrorKey(error) }
}

export function useCreateProject(signal: AbortSignal) {
  const client = useQueryClient()
  const channel = inject(changes)
  const { refetch } = useProjects()
  async function check() {
    // Even an initial list read may have started before the write.
    await client.cancelQueries({ queryKey: projectKeys.list() })
    if (signal.aborted) return false
    const result = await refetch()
    return result.isSuccess
  }
  const mutation = useMutation({
    async onSuccess(project) {
      const queryKey = projectKeys.list()
      await client.cancelQueries({ queryKey })
      if (signal.aborted) return
      client.setQueryData(projectKeys.detail(project.id), project)
      client.setQueryData<Project[]>(
        queryKey,
        (list) => list && [...list.filter((item) => item.id !== project.id), project],
      )
      void client.invalidateQueries({ queryKey })
      channel?.postMessage(null)
    },
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    async mutationFn(body: Parameters<typeof createProject>[0]) {
      if (!navigator.onLine) throw new ApiError('offline')
      try {
        return await createProject(body, signal)
      } catch (error) {
        // Only a rejection proves the write failed once the request has started.
        if (
          signal.aborted ||
          (error instanceof ApiError && error.status && error.status >= 400 && error.status < 500)
        )
          throw error
        throw new UnconfirmedCreation()
      }
    },
  })
  return { create: mutation.mutateAsync, check }
}
