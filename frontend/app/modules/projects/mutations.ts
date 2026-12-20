import { projectKeys } from './keys'
import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError } from '~/shared/api'
import { createProject } from './requests'

export class UnconfirmedCreation extends Error {}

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
