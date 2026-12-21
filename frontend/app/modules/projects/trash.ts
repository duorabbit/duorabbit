import { onlineManager, useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { t } from '~/shared/i18n'
import type { Project } from './project'
import { changes } from './update'
import { readProject, changeTrash } from './requests'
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
  const result = shallowRef<Project>()
  const error = ref('')
  function dismissStaleActions() {
    target.value = undefined
    result.value = undefined
  }
  channel?.addEventListener('message', dismissStaleActions, { signal })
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
  const uncertain = shallowRef<Project>()
  const busy = ref(false)
  const disabled = computed(() => busy.value || !online.value || masked())
  async function publish(saved: Project, previous: Project) {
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
    error.value = ''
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
        error.value = t('projects.gone')
        expired(project.id)
        channel?.postMessage(null)
      } else if (!uncertain.value) error.value = t(requestErrorKey(cause))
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
  const state = { uncertain, expired, confirm, target, result, error, change, disabled }
  provide(key, state)
  return state
}
