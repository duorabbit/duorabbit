import { onlineManager, useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { t } from '~/shared/i18n'
import type { Project } from './project'
import { changes } from './update'
import { eraseProject, readProject, changeTrash } from './requests'
import { projectKeys } from './keys'

const key: InjectionKey<ReturnType<typeof provideTrash>> = Symbol()
export function useTrash() {
  const trash = inject(key)
  if (!trash) throw new Error('Missing trash provider')
  return trash
}
export function provideTrash(masked: () => boolean) {
  const client = useQueryClient()
  const channel = inject(changes)
  const router = useRouter()
  const controller = new AbortController()
  const { signal } = controller
  onBeforeUnmount(() => {
    controller.abort()
  })
  const online = ref(onlineManager.isOnline())
  onBeforeUnmount(
    onlineManager.subscribe((value) => {
      online.value = value
    }),
  )
  const target = shallowRef<Project>()
  watch([masked, online], ([hidden, connected]) => {
    if (target.value?.delete_at && (hidden || !connected)) target.value = undefined
  })
  const result = shallowRef<Project>()
  const notice = ref('')
  function dismissStaleActions() {
    target.value = undefined
    result.value = undefined
  }
  channel?.addEventListener(
    'message',
    () => {
      if (target.value?.delete_at) notice.value = t('projects.eraseCancelled')
      dismissStaleActions()
    },
    { signal },
  )
  watch(
    () => router.currentRoute.value.fullPath,
    () => {
      target.value = undefined
    },
  )
  onDeactivated(dismissStaleActions)
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: (project: Project) => changeTrash(project.id, !!project.delete_at, signal),
  })
  const uncertain = shallowRef<Project | string>()
  const busy = ref(false)
  const disabled = computed(() => busy.value || !online.value || masked())
  async function refreshProject(saved: Project) {
    const detail = projectKeys.detail(saved.id)
    const list = projectKeys.list()
    await Promise.all([
      client.cancelQueries({ queryKey: detail }),
      client.cancelQueries({ queryKey: list }),
    ])
    signal.throwIfAborted()
    client.setQueryData(detail, saved)
    client.setQueryData<Project[]>(list, (sites) =>
      sites?.map((site) => (site.id === saved.id ? saved : site)),
    )
    void client.invalidateQueries({ queryKey: list })
  }
  async function publish(saved: Project, previous: Project) {
    await refreshProject(saved)
    if (!!saved.delete_at === !!previous.delete_at) return
    uncertain.value = undefined
    channel?.postMessage(null)
    result.value = saved
    if (saved.delete_at && router.currentRoute.value.params.id === saved.id)
      await router.replace('/projects')
  }
  async function change(project: Project, checkOnly = false) {
    if (disabled.value || !navigator.onLine) return
    busy.value = true
    target.value = undefined
    result.value = undefined
    notice.value = ''
    uncertain.value = undefined
    try {
      if (!checkOnly) {
        try {
          const saved = await mutation.mutateAsync(project)
          await publish(saved, project)
          return
        } catch (cause) {
          if (
            signal.aborted ||
            (cause instanceof ApiError && cause.status && cause.status >= 400 && cause.status < 500)
          )
            throw cause
        }
      }
      uncertain.value = project
      if (!masked() && online.value) await publish(await readProject(project.id, signal), project)
    } catch (cause) {
      if (signal.aborted) return
      if (cause instanceof ApiError && cause.code === 'project_not_found') {
        uncertain.value = undefined
        notice.value = t('projects.gone')
        expired(project.id)
        channel?.postMessage(null)
      } else if (!uncertain.value) notice.value = t(requestErrorKey(cause))
    } finally {
      busy.value = false
    }
  }
  const removal = useMutation({
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    mutationFn: (id: string) => eraseProject(id, signal),
  })
  async function erase(project: Project, typed: string) {
    if (
      disabled.value ||
      !navigator.onLine ||
      !project.delete_at ||
      typed !== project.name ||
      target.value !== project ||
      router.currentRoute.value.path !== '/projects/trash'
    )
      return
    busy.value = true
    result.value = undefined
    uncertain.value = undefined
    notice.value = ''
    try {
      const current = await readProject(project.id, signal)
      signal.throwIfAborted()
      if (target.value !== project || masked() || !online.value) return
      if (
        current.delete_at !== project.delete_at ||
        current.name !== project.name ||
        current.allowed_domains.length !== project.allowed_domains.length ||
        current.allowed_domains.some((domain, i) => domain !== project.allowed_domains[i])
      ) {
        await refreshProject(current)
        notice.value = t('projects.eraseChanged')
        channel?.postMessage(null)
        return
      }
      target.value = undefined
      try {
        await removal.mutateAsync(project.id)
        if (!signal.aborted) forget(project.id, t('projects.erased'))
      } catch (cause) {
        if (
          signal.aborted ||
          (cause instanceof ApiError && cause.status && cause.status >= 400 && cause.status < 500)
        )
          throw cause
        await verifyRemoval(project.id)
      }
    } catch (cause) {
      if (signal.aborted) return
      if (cause instanceof ApiError && cause.status === 404 && cause.code === 'project_not_found')
        forget(project.id, t('projects.gone'))
      else notice.value = t(requestErrorKey(cause))
    } finally {
      target.value = undefined
      busy.value = false
    }
  }
  function forget(id: string, message: string) {
    uncertain.value = undefined
    client.removeQueries({ queryKey: projectKeys.detail(id) })
    client.removeQueries({ queryKey: projectKeys.picture(id) })
    const list = projectKeys.list()
    void client.cancelQueries({ queryKey: list })
    client.setQueryData<Project[]>(list, (sites) => sites?.filter((site) => site.id !== id))
    void client.invalidateQueries({ queryKey: list })
    channel?.postMessage('erased')
    notice.value = message
  }
  async function verifyRemoval(id: string) {
    uncertain.value = id
    if (masked() || !online.value) return
    try {
      const current = await readProject(id, signal)
      await refreshProject(current)
      if (uncertain.value === id) {
        uncertain.value = undefined
        notice.value = t('projects.stillExists')
      }
    } catch (cause) {
      if (
        !signal.aborted &&
        cause instanceof ApiError &&
        cause.status === 404 &&
        cause.code === 'project_not_found'
      )
        forget(id, t('projects.gone'))
    }
  }
  async function checkAgain() {
    if (disabled.value || !uncertain.value) return
    if (typeof uncertain.value !== 'string') return change(uncertain.value, true)
    busy.value = true
    try {
      await verifyRemoval(uncertain.value)
    } finally {
      busy.value = false
    }
  }
  function confirm(project: Project) {
    target.value = project
  }
  function expired(id: string) {
    void client.invalidateQueries({ queryKey: projectKeys.detail(id) })
    void client.invalidateQueries({ queryKey: projectKeys.list() })
  }
  const state = {
    checkAgain,
    erase,
    uncertain,
    expired,
    confirm,
    target,
    result,
    notice,
    change,
    disabled,
  }
  provide(key, state)
  return state
}
