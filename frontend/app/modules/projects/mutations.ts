import { projectKeys } from './keys'
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { createProject } from './requests'

class UnconfirmedCreation extends Error {}

export function creationError(error: unknown) {
  if (error instanceof UnconfirmedCreation)
    return { uncertain: true, message: 'projects.uncertain' } as const
  switch (error instanceof ApiError ? error.code : undefined) {
    case 'invalid_description':
      return { field: 'description', message: 'projects.invalidDescription' } as const
    case 'invalid_name':
      return { field: 'name', message: 'projects.invalidName' } as const
    case 'invalid_time_zone':
      return { field: 'timeZone', message: 'projects.invalidZone' } as const
    case 'invalid_domain':
      return { field: 'domains', message: 'projects.invalidDomain' } as const
    case 'too_many_domains':
      return { field: 'domains', message: 'projects.tooManyDomains' } as const
    default:
      return { message: requestErrorKey(error) }
  }
}

export function useCreateProject(signal: AbortSignal) {
  const client = useQueryClient()
  return useMutation({
    onSuccess() {
      if (!signal.aborted) void client.invalidateQueries({ queryKey: projectKeys.list() })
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
}
