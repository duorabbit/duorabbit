<script setup lang="ts">
import ProjectAvatar from './ProjectAvatar.vue'
import { t } from '~/shared/i18n'
import { AppButton, AppDialog } from '~/shared/ui'
import type { Project } from './project'
import { usePictureEditor } from './picture'
const props = defineProps<{ project: Project; masked: boolean; online: boolean }>()
const { save, uncertain, message, busy } = usePictureEditor(props.project.id, () => props.masked)
const input = useTemplateRef<HTMLInputElement>('input')
const canvas = useTemplateRef<HTMLCanvasElement>('canvas')
const source = shallowRef<ImageBitmap>()
const removing = ref(false)
const zoom = ref(1)
const x = ref(0)
const y = ref(0)
const side = computed(() =>
  source.value ? Math.max(1, Math.min(source.value.width, source.value.height) / zoom.value) : 1,
)
function pan(dx: number, dy: number) {
  const image = source.value
  if (!image || locked.value || uncertain.value !== undefined) return
  const limit = (offset: number, extent: number) =>
    Math.min((extent - side.value) / 2, Math.max((side.value - extent) / 2, offset))
  x.value = limit(x.value + dx * side.value, image.width)
  y.value = limit(y.value + dy * side.value, image.height)
}
watch(zoom, () => {
  pan(0, 0)
})
let last = { x: 0, y: 0 }
function start(event: PointerEvent) {
  canvas.value?.setPointerCapture(event.pointerId)
  last = { x: event.clientX, y: event.clientY }
}
function drag(event: PointerEvent) {
  const el = canvas.value
  if (!el?.hasPointerCapture(event.pointerId)) return
  pan((event.clientX - last.x) / el.clientWidth, (event.clientY - last.y) / el.clientHeight)
  last = { x: event.clientX, y: event.clientY }
}
const encoding = ref(false)
const locked = computed(() => busy.value || encoding.value)
let selection = 0
function close() {
  uncertain.value = undefined
  selection++
  source.value?.close()
  source.value = undefined
  removing.value = false
  message.value = ''
}
onBeforeUnmount(close)
async function choose(file?: File) {
  if (!file || locked.value || props.masked) return
  close()
  const current = selection
  try {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error()
    const image = await createImageBitmap(file)
    if (current !== selection) {
      image.close()
      return
    }
    source.value = image
    x.value = y.value = 0
    zoom.value = 1
  } catch {
    if (current === selection) message.value = 'picture.invalid'
  }
}
watchPostEffect(() => {
  const image = source.value
  const target = canvas.value
  if (!image || !target) return
  const size = side.value
  target.width = target.height = Math.min(512, Math.floor(size))
  target
    .getContext('2d')
    ?.drawImage(
      image,
      (image.width - size) / 2 - x.value,
      (image.height - size) / 2 - y.value,
      size,
      size,
      0,
      0,
      target.width,
      target.height,
    )
})
function encode(target: HTMLCanvasElement, type: string) {
  return new Promise<Blob | null>((resolve) => {
    target.toBlob(resolve, type, 0.9)
  })
}
async function confirm() {
  if (locked.value || props.masked || !props.online) return
  encoding.value = true
  try {
    let file: Blob | null = null
    if (uncertain.value === undefined && !removing.value) {
      const target = canvas.value
      if (!target) return
      file = await encode(target, 'image/png')
      if (file && file.size > 1048576) file = await encode(target, 'image/webp')
      if (!file || file.size > 1048576) {
        message.value = 'picture.invalid'
        return
      }
    }
    if (await save(file)) close()
  } finally {
    encoding.value = false
  }
}
</script>
<template>
  <div
    class="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-(--line) p-3"
    @dragover.prevent
    @drop.prevent="choose($event.dataTransfer?.files[0])"
  >
    <ProjectAvatar :project="project" style="--avatar-size: 56px" />
    <input
      ref="input"
      hidden
      type="file"
      accept="image/png,image/jpeg,image/webp"
      @change="
        choose(input?.files?.[0]);
        if (input) input.value = ''
      "
    />
    <AppButton variant="secondary" @click="input?.click()">{{ t('picture.choose') }}</AppButton>
    <AppButton
      v-if="project.has_picture"
      variant="secondary"
      @click="
        message = '';
        removing = true
      "
      >{{ t('picture.remove') }}</AppButton
    >
    <p class="text-sm text-(--muted)">{{ t('picture.hint') }}</p>
    <p v-if="message && !source && !removing" role="alert">{{ t(message) }}</p>
  </div>
  <AppDialog
    v-if="!masked && (source || removing)"
    :model-value="true"
    :title="t(removing ? 'picture.confirm' : 'picture.crop')"
    @update:model-value="!locked && close()"
  >
    <div class="grid grid-cols-1 gap-3">
      <h2>{{ t(removing ? 'picture.confirm' : 'picture.crop') }}</h2>
      <template v-if="source">
        <canvas
          ref="canvas"
          tabindex="0"
          :aria-label="t('picture.move')"
          class="aspect-square w-full min-w-0 cursor-grab touch-none rounded-lg active:cursor-grabbing"
          @pointerdown="start"
          @pointermove="drag"
          @keydown.left.prevent="pan(-0.05, 0)"
          @keydown.right.prevent="pan(0.05, 0)"
          @keydown.up.prevent="pan(0, -0.05)"
          @keydown.down.prevent="pan(0, 0.05)"
        />
        <p class="text-sm text-(--muted)">{{ t('picture.move') }}</p>
        <label
          >{{ t('picture.zoom')
          }}<input
            v-model.number="zoom"
            class="block w-full"
            type="range"
            min="1"
            max="4"
            step=".05"
            :disabled="locked || uncertain !== undefined"
        /></label>
      </template>
      <p v-if="uncertain !== undefined" role="alert">{{ t('picture.uncertain') }}</p>
      <p v-if="message" role="alert">{{ t(message) }}</p>
      <div class="flex flex-wrap justify-end gap-2">
        <AppButton variant="secondary" :disabled="locked" @click="close">{{
          t('projects.cancel')
        }}</AppButton>
        <AppButton :busy="locked" :disabled="!online" @click="confirm">{{
          t(
            uncertain !== undefined
              ? 'projects.checkAgain'
              : removing
                ? 'picture.remove'
                : 'picture.save',
          )
        }}</AppButton>
      </div>
    </div>
  </AppDialog>
</template>
