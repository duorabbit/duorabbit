import { useMutation, useQueryClient } from '@tanstack/vue-query'
import { ApiError, requestErrorKey } from '~/shared/api'
import { projectKeys } from './keys'
import { readPicture, readProject, writePicture } from './requests'
import { changes } from './update'

export function usePictureEditor(id: string, masked: () => boolean) {
  const client = useQueryClient()
  const channel = inject(changes)
  const controller = new AbortController()
  const { signal } = controller
  onBeforeUnmount(() => {
    controller.abort()
  })
  const message = ref<ReturnType<typeof requestErrorKey> | 'picture.invalid' | ''>('')
  const key = projectKeys.detail(id)
  const uncertain = shallowRef<Blob | null>()
  async function matches(file: Blob | null) {
    try {
      const stored = await readPicture(id, signal)
      if (!file || stored.size !== file.size) return false
      const expected = new Uint8Array(await file.arrayBuffer())
      const actual = new Uint8Array(await stored.arrayBuffer())
      return actual.every((byte, index) => byte === expected[index])
    } catch (error) {
      if (error instanceof ApiError && error.code === 'picture_not_found') return file === null
      throw error
    }
  }
  const mutation = useMutation({
    networkMode: 'always',
    retry: false,
    gcTime: 0,
    async mutationFn(file: Blob | null) {
      let fresh = await readProject(id, signal)
      signal.throwIfAborted()
      if (fresh.delete_at) {
        client.setQueryData(key, fresh)
        void client.invalidateQueries({ queryKey: projectKeys.list() })
        return false
      }
      if (masked() || !navigator.onLine) return false
      if (uncertain.value === undefined) {
        try {
          await writePicture(id, file, signal)
        } catch (error) {
          if (
            signal.aborted ||
            (error instanceof ApiError && error.status && error.status >= 400 && error.status < 500)
          )
            throw error
          uncertain.value = file
          fresh = await readProject(id, signal)
        }
      }
      if (uncertain.value !== undefined) {
        if (fresh.delete_at) {
          client.setQueryData(key, fresh)
          void client.invalidateQueries({ queryKey: projectKeys.list() })
          return false
        }
        if (fresh.has_picture !== !!file || !(await matches(file))) return false
        uncertain.value = undefined
      }
      const pictureKey = projectKeys.picture(id)
      await client.cancelQueries({ queryKey: pictureKey })
      await client.cancelQueries({ queryKey: key })
      signal.throwIfAborted()
      if (file) client.setQueryData(pictureKey, file)
      else client.removeQueries({ queryKey: pictureKey })
      client.setQueryData(key, { ...fresh, has_picture: !!file })
      void client.invalidateQueries({ queryKey: projectKeys.list() })
      channel?.postMessage(file ? null : 'picture-removed')
      return true
    },
  })
  async function save(file: Blob | null) {
    if (signal.aborted || masked() || mutation.isPending.value) return false
    message.value = ''
    try {
      return await mutation.mutateAsync(uncertain.value === undefined ? file : uncertain.value)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'project_not_found')
        void client.invalidateQueries({ queryKey: projectKeys.all })
      message.value =
        error instanceof ApiError && error.code === 'invalid_picture'
          ? 'picture.invalid'
          : requestErrorKey(error)
      return false
    } finally {
      mutation.reset()
    }
  }
  return { save, uncertain, message, busy: mutation.isPending }
}
