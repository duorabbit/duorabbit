import { onlineManager, useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { t } from '~/shared/i18n'
import type { Project } from './project'
import { changes } from './update'
import { skipWriteVerification, eraseProject, readProject, changeTrash } from './requests'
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
  const notice = ref<{ message: string; variant: 'error' | 'success' | 'info' | 'warning' }>()
  function dismissStaleActions() {
    target.value = undefined
    result.value = undefined
  }
  channel?.addEventListener(
    'message',
    () => {
      if (target.value?.delete_at)
        notice.value = { message: t('projects.eraseCancelled'), variant: 'info' }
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
  const pending = shallowRef<{ restoring?: string; message: string }>()
  const disabled = computed(() => !!pending.value || !online.value || masked())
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
  async function change(project: Project, action?: 'undo' | 'check') {
    if (disabled.value || !navigator.onLine) return
    if (action === 'check') pending.value = { message: t('projects.checkingTrash') }
    else if (action === 'undo') pending.value = { message: t('projects.undoing') }
    else if (project.delete_at)
      pending.value = { restoring: project.id, message: t('projects.restoring') }
    else pending.value = { message: t('projects.moving') }
    target.value = undefined
    result.value = undefined
    notice.value = undefined
    uncertain.value = undefined
    try {
      if (action !== 'check') {
        try {
          const saved = await mutation.mutateAsync(project)
          await publish(saved, project)
          return
        } catch (cause) {
          if (skipWriteVerification(signal, cause)) throw cause
        }
      }
      pending.value = { message: t('projects.checkingTrash') }
      uncertain.value = project
      if (!masked() && online.value) await publish(await readProject(project.id, signal), project)
    } catch (cause) {
      if (signal.aborted) return
      if (cause instanceof ApiError && cause.code === 'project_not_found') {
        uncertain.value = undefined
        notice.value = { message: t('projects.gone'), variant: 'info' }
        expired(project.id)
        channel?.postMessage(null)
      } else if (!uncertain.value)
        notice.value = { message: t(requestErrorKey(cause)), variant: 'error' }
    } finally {
      pending.value = undefined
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
    pending.value = { message: t('projects.checkingTrash') }
    result.value = undefined
    uncertain.value = undefined
    notice.value = undefined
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
        notice.value = { message: t('projects.eraseChanged'), variant: 'warning' }
        channel?.postMessage(null)
        return
      }
      target.value = undefined
      try {
        pending.value = { message: t('projects.erasing') }
        await removal.mutateAsync(project.id)
        if (!signal.aborted) forget(project.id, true)
      } catch (cause) {
        if (skipWriteVerification(signal, cause)) throw cause
        await verifyRemoval(project.id)
      }
    } catch (cause) {
      if (signal.aborted) return
      if (cause instanceof ApiError && cause.status === 404 && cause.code === 'project_not_found')
        forget(project.id)
      else notice.value = { message: t(requestErrorKey(cause)), variant: 'error' }
    } finally {
      target.value = undefined
      pending.value = undefined
    }
  }
  function forget(id: string, erased = false) {
    uncertain.value = undefined
    client.removeQueries({ queryKey: projectKeys.detail(id) })
    client.removeQueries({ queryKey: projectKeys.picture(id) })
    const list = projectKeys.list()
    void client.cancelQueries({ queryKey: list })
    client.setQueryData<Project[]>(list, (sites) => sites?.filter((site) => site.id !== id))
    void client.invalidateQueries({ queryKey: list })
    channel?.postMessage('erased')
    notice.value = erased
      ? { message: t('projects.erased'), variant: 'success' }
      : { message: t('projects.gone'), variant: 'info' }
  }
  async function verifyRemoval(id: string) {
    pending.value = { message: t('projects.checkingTrash') }
    uncertain.value = id
    if (masked() || !online.value) return
    try {
      const current = await readProject(id, signal)
      await refreshProject(current)
      if (uncertain.value === id) {
        uncertain.value = undefined
        notice.value = { message: t('projects.stillExists'), variant: 'warning' }
      }
    } catch (cause) {
      if (
        !signal.aborted &&
        cause instanceof ApiError &&
        cause.status === 404 &&
        cause.code === 'project_not_found'
      )
        forget(id)
    }
  }
  async function checkAgain() {
    if (disabled.value || !uncertain.value) return
    if (typeof uncertain.value !== 'string') return change(uncertain.value, 'check')
    try {
      await verifyRemoval(uncertain.value)
    } finally {
      pending.value = undefined
    }
  }
  const menuButton = shallowRef<HTMLElement>()
  watch(target, (project) => {
    if (!project) menuButton.value = undefined
  })
  function confirm(project: Project, trigger?: HTMLElement | null) {
    menuButton.value = trigger ?? undefined
    target.value = project
  }
  function expired(id: string) {
    void client.invalidateQueries({ queryKey: projectKeys.detail(id) })
    void client.invalidateQueries({ queryKey: projectKeys.list() })
  }
  const state = {
    pending,
    checkAgain,
    erase,
    uncertain,
    expired,
    confirm,
    menuButton,
    target,
    result,
    notice,
    change,
    disabled,
  }
  provide(key, state)
  return state
}
