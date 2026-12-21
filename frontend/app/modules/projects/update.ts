import { onlineManager, useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { projectKeys } from './keys'
import type { Project } from './project'
import { readProject, replaceProject } from './requests'

export const changes: InjectionKey<BroadcastChannel> = Symbol()
export function useProjectUpdates() {
  const client = useQueryClient()
  const channel = new BroadcastChannel('duorabbit-projects')
  provide(changes, channel)
  function refresh(event: MessageEvent<unknown>) {
    if (event.data === 'picture-removed') {
      // Let the metadata hide removed pictures without fetching their missing files.
      void client.invalidateQueries({ queryKey: projectKeys.pictures, refetchType: 'none' })
      void client.invalidateQueries({
        queryKey: projectKeys.all,
        predicate: (query) => query.queryKey[1] !== projectKeys.pictures[1],
      })
      return
    }
    void client.invalidateQueries({ queryKey: projectKeys.all })
  }
  channel.onmessage = refresh
  onBeforeUnmount(() => {
    channel.close()
  })
}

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
  const channel = inject(changes)
  const controller = new AbortController()
  const { signal } = controller
  onBeforeUnmount(() => {
    controller.abort()
  })
  const key = projectKeys.detail(id)
  function reconnect() {
    if (client.getQueryState(key)?.status === 'success')
      void client.invalidateQueries({ queryKey: key })
  }
  window.addEventListener('online', reconnect)
  onBeforeUnmount(() => {
    window.removeEventListener('online', reconnect)
  })
  const rejected = ref<
    | 'invalid_name'
    | 'invalid_description'
    | 'invalid_time_zone'
    | 'invalid_domain'
    | 'too_many_domains'
  >()
  const unavailable = ref(false)
  const message = ref<ReturnType<typeof requestErrorKey> | ''>('')
  const online = ref(onlineManager.isOnline())
  onBeforeUnmount(
    onlineManager.subscribe((value) => {
      online.value = value
    }),
  )
  const uncertain = shallowRef<Settings>()
  const checking = ref(false)
  async function publish(saved: Project) {
    await client.cancelQueries({ queryKey: key })
    signal.throwIfAborted()
    client.setQueryData(key, saved)
    void client.invalidateQueries({ queryKey: projectKeys.list() })
  }
  function failed(error: unknown) {
    if (signal.aborted) return
    if (
      error instanceof ApiError &&
      (error.code === 'invalid_name' ||
        error.code === 'invalid_description' ||
        error.code === 'invalid_time_zone' ||
        error.code === 'invalid_domain' ||
        error.code === 'too_many_domains')
    ) {
      rejected.value = error.code
      return
    }
    if (error instanceof ApiError && error.code === 'project_not_found') {
      unavailable.value = true
      void client.invalidateQueries({ queryKey: key, refetchType: 'none' })
      void client.invalidateQueries({ queryKey: projectKeys.list() })
    } else message.value = requestErrorKey(error)
  }
  async function verify() {
    const body = uncertain.value
    if (!body || checking.value || masked() || !navigator.onLine) return
    checking.value = true
    message.value = ''
    try {
      const current = await readProject(id, signal)
      await publish(current)
      if (!current.delete_at && sameSettings(current, body)) {
        channel?.postMessage(null)
        uncertain.value = undefined
        return current
      }
    } catch (error) {
      failed(error)
    } finally {
      checking.value = false
    }
  }
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    async mutationFn({ expected, body }: { expected: Project; body: Settings }) {
      await client.cancelQueries({ queryKey: key })
      const fresh = await readProject(id, signal)
      signal.throwIfAborted()
      if (fresh.delete_at || !sameSettings(expected, fresh)) {
        client.setQueryData(key, fresh)
        void client.invalidateQueries({ queryKey: projectKeys.list() })
        return
      }
      if (masked() || !navigator.onLine) return
      let saved: Project
      try {
        saved = await replaceProject(id, body, signal)
      } catch (error) {
        if (
          signal.aborted ||
          (error instanceof ApiError && error.status && error.status >= 400 && error.status < 500)
        )
          throw error
        uncertain.value = body
        return verify()
      }
      await publish(saved)
      channel?.postMessage(null)
      return saved
    },
  })
  async function update(expected: Project, body: Settings) {
    message.value = ''
    rejected.value = undefined
    try {
      return await mutation.mutateAsync({ expected, body })
    } catch (error) {
      failed(error)
    }
  }
  const busy = computed(() => mutation.isPending.value || checking.value)
  return { update, rejected, unavailable, message, busy, online, uncertain, verify }
}
