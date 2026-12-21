import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { projectKeys } from './keys'
import type { Project } from './project'
import { readProject, replaceProject } from './requests'

type Settings = Parameters<typeof replaceProject>[1]
export function sameSettings(a: Settings, b: Settings) {
  return (
    a.name === b.name &&
    a.description === b.description &&
    a.time_zone === b.time_zone &&
    a.allowed_domains.length === b.allowed_domains.length &&
    a.allowed_domains.every((domain, i) => domain === b.allowed_domains[i])
  )
}

export function useUpdateProject(id: string, masked: () => boolean) {
  const client = useQueryClient()
  const controller = new AbortController()
  const { signal } = controller
  onBeforeUnmount(() => controller.abort())
  const key = projectKeys.detail(id)
  const unavailable = ref(false)
  const message = ref('')
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    async mutationFn({
      expected,
      name,
      description,
    }: {
      expected: Project
      name: string
      description: string
    }) {
      await client.cancelQueries({ queryKey: key })
      const fresh = await readProject(id, signal)
      signal.throwIfAborted()
      if (fresh.delete_at || !sameSettings(expected, fresh)) {
        client.setQueryData(key, fresh)
        void client.invalidateQueries({ queryKey: projectKeys.list() })
        return
      }
      if (masked() || !navigator.onLine) return
      const body = {
        name,
        description,
        time_zone: fresh.time_zone,
        allowed_domains: fresh.allowed_domains,
      }
      const saved = await replaceProject(id, body, signal)
      await client.cancelQueries({ queryKey: key })
      signal.throwIfAborted()
      client.setQueryData(key, saved)
      void client.invalidateQueries({ queryKey: projectKeys.list() })
      return saved
    },
  })
  async function update(expected: Project, name: string, description: string) {
    message.value = ''
    try {
      return await mutation.mutateAsync({ expected, name, description })
    } catch (error) {
      if (signal.aborted) return
      if (error instanceof ApiError && error.code === 'project_not_found') {
        unavailable.value = true
        void client.invalidateQueries({ queryKey: projectKeys.list() })
      } else message.value = requestErrorKey(error)
    }
  }
  return { update, unavailable, message, busy: mutation.isPending }
}
