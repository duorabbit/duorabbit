<script setup lang="ts">
import {
  IconX,
  IconHelp,
  IconExternalLink,
  IconChevronLeft,
  IconChevronRight,
  IconPalette,
  IconLogout,
  IconUser,
  IconSettings,
} from '@tabler/icons-vue'
import { AppDialog } from '~/shared/ui'
import { t } from '~/shared/i18n'
import { useVersion } from './queries'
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
const helpMenu = useTemplateRef<HTMLElement>('helpMenu')
const helpButton = useTemplateRef<HTMLButtonElement>('helpButton')
type Submenu = 'theme' | 'help'
const choosing = ref<Submenu>()
const version = useVersion(computed(() => choosing.value === 'help'))
watch(version, position, { flush: 'post' })
function button(menu: Submenu) {
  return menu === 'theme' ? themeButton.value : helpButton.value
}
const repository = 'https://github.com/duorabbit/duorabbit'
const links = [
  ['shell.releases', '/releases'],
  ['shell.github', ''],
  ['shell.discussions', '/discussions'],
  ['shell.bug', '/issues/new'],
] as const
function move(step: number, level = panel.value) {
  const items = level?.querySelectorAll<HTMLElement>('a,button')
  if (!items?.length) return
  const index = Array.from(items).findIndex((item) => item === document.activeElement)
  items[(index + step + items.length) % items.length]?.focus()
}
let timer: number | undefined
function cancelHover() {
  clearTimeout(timer)
}
function hover(event: PointerEvent, menu: Submenu) {
  if (!props.phone && event.pointerType === 'mouse')
    timer = window.setTimeout(() => void show(menu, false), 180)
}
async function show(menu: Submenu, focus = true) {
  clearTimeout(timer)
  focus ||= !!options.value?.contains(document.activeElement)
  choosing.value = menu
  await nextTick()
  position()
  if (focus)
    options.value
      ?.querySelector<HTMLElement>(menu === 'theme' ? '[aria-checked="true"]' : 'a')
      ?.focus()
}
async function back() {
  cancelHover()
  const menu = choosing.value
  choosing.value = undefined
  await nextTick()
  if (menu) button(menu)?.focus()
}
function escape() {
  if (choosing.value) void back()
  else dismiss()
}
function dismiss() {
  open.value = false
  props.trigger.focus()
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
  const anchor = choosing.value && button(choosing.value)
  if (sub && anchor) {
    const right = el.offsetLeft + el.offsetWidth + 8
    const fits = right + sub.offsetWidth <= innerWidth - 8
    place(
      sub,
      fits ? right : el.offsetLeft - sub.offsetWidth - 8,
      anchor.getBoundingClientRect().top - 8,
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
        :aria-expanded="choosing === 'theme'"
        @pointerenter="hover($event, 'theme')"
        @pointerleave="cancelHover"
        @click="show('theme')"
        @keydown.right.prevent="show('theme')"
      >
        <IconPalette aria-hidden="true" />{{ t('settings.theme')
        }}<span class="ml-auto">{{ theme }}</span><IconChevronRight aria-hidden="true" />
      </button>
      <hr />
      <button
        ref="helpButton"
        class="w-full justify-start"
        aria-haspopup="menu"
        :aria-expanded="choosing === 'help'"
        @pointerenter="hover($event, 'help')"
        @pointerleave="cancelHover"
        @click="show('help')"
        @keydown.right.prevent="show('help')"
      >
        <IconHelp aria-hidden="true" />{{ t('shell.help')
        }}<IconChevronRight class="ml-auto" aria-hidden="true" />
      </button>
      <button class="w-full justify-start" @click="$emit('logout')">
        <IconLogout aria-hidden="true" />{{ t('account.signOut') }}
      </button>
    </div>
    <div
      v-if="choosing"
      ref="options"
      :key="choosing"
      class="level"
      :class="{ panel: !phone, submenu: !phone && choosing === 'theme' }"
      @keydown.left.prevent="back"
      @keydown.esc.stop.prevent="back"
    >
      <button v-if="phone" @click="back">
        <IconChevronLeft aria-hidden="true" />{{ t('shell.back') }}
      </button>
      <slot v-if="choosing === 'theme'" :close="back" />
      <template v-else>
        <div
          ref="helpMenu"
          role="menu"
          :aria-label="t('shell.help')"
          @keydown.down.prevent="move(1, helpMenu)"
          @keydown.up.prevent="move(-1, helpMenu)"
        >
          <template v-for="[label, path] in links" :key="label">
            <hr v-if="label === 'shell.discussions'" role="separator" />
            <a
              role="menuitem"
              tabindex="-1"
              class="flex min-h-11 items-center gap-2 rounded-lg px-3 font-medium hover:bg-(--field)"
              :href="repository + path"
              target="_blank"
              rel="noopener noreferrer"
              @click="dismiss"
            >
              {{ t(label) }}<IconExternalLink class="ml-auto" aria-hidden="true" />
            </a>
          </template>
        </div>
        <p v-if="version" class="border-t border-(--line) p-3 wrap-anywhere">
          {{ t('common.product') }} {{ version }}
        </p>
      </template>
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
  border-radius: var(--radius-xl);
  background: var(--menu);
  padding: 8px;
  box-shadow: var(--overlay-shadow);
}
.submenu {
  width: 192px;
}
hr {
  margin: 8px 0;
  border-color: var(--line);
}
</style>
