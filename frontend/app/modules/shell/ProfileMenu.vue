<script setup lang="ts">
import {
  IconX,
  IconChevronLeft,
  IconChevronRight,
  IconPalette,
  IconLogout,
  IconUser,
  IconSettings,
} from '@tabler/icons-vue'
import { AppDialog } from '~/shared/ui'
import { t } from '~/shared/i18n'
import ProfileAvatar from './ProfileAvatar.vue'
const props = defineProps<{
  firstVisit: boolean
  theme: string
  trigger: HTMLElement
  phone: boolean
  collapsed: boolean
  email: string
}>()
const open = defineModel<boolean>({ required: true })
defineEmits<{ logout: [] }>()
const panel = useTemplateRef<HTMLElement>('panel')
const themeButton = useTemplateRef<HTMLButtonElement>('themeButton')
const options = useTemplateRef<HTMLElement>('options')
const choosing = ref(false)
function move(step: number) {
  const items = panel.value?.querySelectorAll<HTMLElement>('a,button')
  if (!items?.length) return
  const index = Array.from(items).findIndex((item) => item === document.activeElement)
  items[(index + step + items.length) % items.length]?.focus()
}
let timer: number | undefined
function cancelHover() {
  clearTimeout(timer)
}
function hover(event: PointerEvent) {
  if (!props.phone && event.pointerType === 'mouse')
    timer = window.setTimeout(() => void show(false), 180)
}
async function show(focus = true) {
  clearTimeout(timer)
  choosing.value = true
  await nextTick()
  position()
  if (focus) options.value?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
}
async function back() {
  choosing.value = false
  await nextTick()
  themeButton.value?.focus()
}
function escape() {
  if (choosing.value) void back()
  else {
    open.value = false
    props.trigger.focus()
  }
}
function position() {
  const el = panel.value
  if (!el || props.phone) return
  const rect = props.trigger.getBoundingClientRect()
  const x = props.firstVisit
    ? rect.right - el.offsetWidth
    : props.collapsed
      ? rect.right + 8
      : rect.left
  const y = props.firstVisit
    ? rect.bottom + 8
    : props.collapsed
      ? rect.bottom - el.offsetHeight
      : rect.top - el.offsetHeight - 8
  place(el, x, y, props.firstVisit ? 'bottom' : props.collapsed ? 'right' : 'top')
  const sub = options.value
  if (sub && themeButton.value) {
    const right = el.offsetLeft + el.offsetWidth + 8
    const fits = right + sub.offsetWidth <= innerWidth - 8
    place(
      sub,
      fits ? right : el.offsetLeft - sub.offsetWidth - 8,
      themeButton.value.getBoundingClientRect().top - 8,
      fits ? 'right' : 'left',
    )
  }
}
function place(el: HTMLElement, x: number, y: number, side: string) {
  el.dataset.side = side
  el.style.left = String(Math.max(8, Math.min(x, innerWidth - el.offsetWidth - 8))) + 'px'
  el.style.top = String(Math.max(8, Math.min(y, innerHeight - el.offsetHeight - 8))) + 'px'
}
function outside(event: Event) {
  if (
    !props.phone &&
    event.target instanceof Node &&
    !props.trigger.contains(event.target) &&
    !panel.value?.contains(event.target) &&
    !options.value?.contains(event.target)
  )
    open.value = false
}
onMounted(() => {
  position()
  if (!props.phone) move(1)
  document.addEventListener('pointerdown', outside)
  document.addEventListener('focusin', outside)
  window.addEventListener('resize', position)
})
onUnmounted(() => {
  clearTimeout(timer)
  document.removeEventListener('pointerdown', outside)
  document.removeEventListener('focusin', outside)
  window.removeEventListener('resize', position)
})
</script>
<template>
  <component
    :is="phone ? AppDialog : 'div'"
    v-bind="phone ? { modelValue: open, title: t('shell.profile'), returnFocus: trigger } : {}"
    @update:model-value="open = $event"
  >
    <div
      v-if="!phone || !choosing"
      ref="panel"
      class="level"
      :class="{ panel: !phone }"
      :role="phone ? undefined : 'dialog'"
      :aria-label="t('shell.profile')"
      @keydown.esc.stop.prevent="escape"
      @keydown.down.prevent="move(1)"
      @keydown.up.prevent="move(-1)"
    >
      <div class="flex items-center gap-3 p-2">
        <ProfileAvatar :email="email" /><strong class="wrap-anywhere">{{ email }}</strong
        ><button v-if="phone" :aria-label="t('settings.close')" @click="open = false">
          <IconX aria-hidden="true" />
        </button>
      </div>
      <hr />
      <NuxtLink
        class="flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium hover:bg-(--field)"
        to="/settings/account"
        @click="open = false"
        ><IconUser aria-hidden="true" />{{ t('settings.account') }}</NuxtLink
      >
      <NuxtLink
        class="flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium hover:bg-(--field)"
        to="/settings/appearance"
        @click="open = false"
        ><IconSettings aria-hidden="true" />{{ t('settings.title') }}</NuxtLink
      >
      <button
        ref="themeButton"
        class="w-full justify-start"
        aria-haspopup="menu"
        :aria-expanded="choosing"
        @pointerenter="hover"
        @pointerleave="cancelHover"
        @click="show()"
        @keydown.right.prevent="show()"
      >
        <IconPalette aria-hidden="true" />{{ t('settings.theme')
        }}<span class="ml-auto">{{ theme }}</span><IconChevronRight aria-hidden="true" />
      </button>
      <hr />
      <button class="w-full justify-start" @click="$emit('logout')">
        <IconLogout aria-hidden="true" />{{ t('account.signOut') }}
      </button>
    </div>
    <div
      v-if="choosing"
      ref="options"
      class="level"
      :class="{ panel: !phone, submenu: !phone }"
      @keydown.left.prevent="back"
      @keydown.esc.stop.prevent="back"
    >
      <button v-if="phone" @click="back">
        <IconChevronLeft aria-hidden="true" />{{ t('shell.back') }}</button
      ><slot :close="back" />
    </div>
  </component>
</template>
<style scoped>
.level {
  animation: arrive 150ms ease-out;
}
[data-side='top'] {
  --from: 0 5px;
}
[data-side='right'] {
  --from: -5px 0;
}
[data-side='left'] {
  --from: 5px 0;
}
@keyframes arrive {
  from {
    opacity: 0;
    translate: var(--from, 0 -5px);
  }
}
.panel {
  position: fixed;
  z-index: 20;
  width: 280px;
  max-height: calc(100dvh - 16px);
  overflow: auto;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  padding: 8px;
  box-shadow: 0 6px 24px #0002;
}
.submenu {
  width: 192px;
}
hr {
  margin: 6px 0;
  border-color: var(--line);
}
</style>
