<script setup lang="ts">
import { isPersonalSettings } from '~/shared/routes'
import type { ProjectOrder, SidebarProject } from './project'
import {
  IconWorld,
  IconSelector,
  IconChevronRight,
  IconChevronDown,
  IconLayoutSidebar,
  IconMenu2,
  IconX,
} from '@tabler/icons-vue'
import ProjectRail from './ProjectRail.vue'
import ProjectSwitcher from './ProjectSwitcher.vue'
import ProfileMenu from './ProfileMenu.vue'
import ProfileButton from './ProfileButton.vue'
import WorkspaceLinks from './WorkspaceLinks.vue'
import SidebarLinks from './SidebarLinks.vue'
import { AppTooltip, AppBrand, AppDialog, AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
const props = defineProps<{
  dirty?: boolean | undefined
  order: ProjectOrder
  recent: string[]
  quick: SidebarProject[]
  sites?: SidebarProject[]
  current?: string
  inTrash?: boolean
  trashCount?: number
  detail: boolean
  creating: boolean
  firstVisit: boolean
  theme: string
  email: string
  busy: boolean
  message: string
  masked: boolean
}>()
const emit = defineEmits<{ create: []; home: []; signOut: []; clear: [] }>()
const switching = ref(false)
const selected = computed(() => props.sites?.find((site) => site.id === props.current))
const switchLabel = computed(() => [t('shell.switch'), selected.value?.name].join(' ').trim())
const anchor = ref<DOMRect>()
const previous = ref<HTMLElement>()
function open(event?: MouseEvent) {
  anchor.value =
    event?.currentTarget instanceof HTMLElement
      ? event.currentTarget.getBoundingClientRect()
      : undefined
  previous.value =
    document.activeElement instanceof HTMLElement ? document.activeElement : undefined
  switching.value = true
}
const profile = ref(false)
const confirm = ref(false)
const cancel = useTemplateRef<HTMLButtonElement>('cancel')
function confirmLogout() {
  if (props.dirty) confirm.value = false
  emit('signOut')
}
const trigger = ref<HTMLElement>()
const router = useRouter()
const settings = computed(() => isPersonalSettings(router.currentRoute.value.name))
const profileButton = useTemplateRef<{ focus(): void; focused(): boolean }>('profileButton')
let restoreFocus = false
watchPostEffect(() => {
  if (settings.value) restoreFocus = true
  else if (restoreFocus && !props.masked) {
    restoreFocus = false
    requestAnimationFrame(() => {
      profileButton.value?.focus()
    })
  }
})
function showProfile(event: MouseEvent) {
  if (!(event.currentTarget instanceof HTMLElement)) return
  trigger.value = event.currentTarget
  emit('clear')
  confirm.value = false
  profile.value = !profile.value
}
async function ask() {
  profile.value = false
  confirm.value = true
  await nextTick()
  cancel.value?.focus()
}
const desktop = matchMedia('(min-width:1200px)')
const mobile = matchMedia('(max-width:767px)')
const wide = ref(desktop.matches)
const phone = ref(mobile.matches)
const drawer = ref(false)
const saved = ref(false)
const collapsed = computed(() => !wide.value || saved.value)
const picker = useTemplateRef<HTMLButtonElement>('picker')
const menuButton = useTemplateRef<HTMLButtonElement>('menuButton')
function resize() {
  const active = document.activeElement
  const restorePicker = switching.value || active === picker.value
  const restoreMenu = drawer.value || active === menuButton.value
  const restoreProfile = profile.value || profileButton.value?.focused()
  const leavingNavigation = phone.value !== mobile.matches && active?.closest('nav, aside, header')
  switching.value = false
  profile.value = false
  wide.value = desktop.matches
  phone.value = mobile.matches
  drawer.value = false
  void nextTick(() => {
    if (restorePicker) picker.value?.focus()
    else if (restoreMenu) menuButton.value?.focus()
    else if (restoreProfile) profileButton.value?.focus()
    else if (leavingNavigation && !active?.isConnected) menuButton.value?.focus()
  })
}
watch(
  () => props.masked,
  () => {
    drawer.value = false
    switching.value = false
    profile.value = false
    confirm.value = false
  },
)
onMounted(() => {
  desktop.addEventListener('change', resize)
  mobile.addEventListener('change', resize)
})
onUnmounted(() => {
  desktop.removeEventListener('change', resize)
  mobile.removeEventListener('change', resize)
})
try {
  saved.value = localStorage.getItem('sidebarCollapsed') === 'true'
} catch {
  // Keep the default when storage is blocked.
}
function windowScroll() {
  drawer.value = false
  emit('home')
  window.scrollTo(0, 0)
}
function toggle() {
  if (!wide.value) {
    drawer.value = !drawer.value
    return
  }
  saved.value = !saved.value
  try {
    localStorage.setItem('sidebarCollapsed', String(saved.value))
  } catch {
    // Keep the in-memory preference.
  }
}
function shortcut(event: KeyboardEvent) {
  if (
    !settings.value &&
    !profile.value &&
    !confirm.value &&
    !drawer.value &&
    !switching.value &&
    !props.masked &&
    !props.firstVisit &&
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    !event.shiftKey &&
    !event.defaultPrevented &&
    !document.querySelector('[role="dialog"]')
  ) {
    if (event.code === 'KeyK' && props.sites?.length) {
      event.preventDefault()
      open()
    } else if (event.code === 'Backslash') {
      event.preventDefault()
      toggle()
    }
  }
}
onActivated(() => {
  resize()
  window.addEventListener('keydown', shortcut)
})
onDeactivated(() => {
  switching.value = false
  confirm.value = false
  profile.value = false
  window.removeEventListener('keydown', shortcut)
})
</script>
<template>
  <div :class="{ workspace: !firstVisit, rail: collapsed }">
    <template v-if="!firstVisit">
      <ProjectSwitcher
        v-if="!masked && sites?.length"
        v-model="switching"
        :sites="sites"
        :order="order"
        :recent="recent"
        :current="selected?.id"
        :anchor="anchor"
        :phone="phone"
        :detail="detail"
        :previous="previous"
        @home="windowScroll"
        @create="emit('create')"
        ><template #avatar="{ site }"><slot name="avatar" :site="site" /></template
      ></ProjectSwitcher>
      <nav v-if="!phone && !masked" class="global-actions" :aria-label="t('shell.workspace')">
        <AppBrand compact />
        <WorkspaceLinks
          compact
          :creating="creating"
          :in-trash="inTrash"
          :trash-count="trashCount"
          :current="!creating && !detail && !inTrash"
          @home="windowScroll"
        >
          <ProjectRail
            v-if="quick.length"
            :sites="quick"
            :pins="order.pins"
            :limit="order.limit"
            :current="current"
          >
            <template #default="{ site }"><slot name="avatar" :site="site" /></template>
          </ProjectRail>
        </WorkspaceLinks>
        <AppTooltip :label="t('shell.profile') + ' ' + email">
          <ProfileButton
            ref="profileButton"
            class="mt-auto"
            :email="email"
            compact
            :aria-expanded="profile"
            @click="showProfile"
          />
        </AppTooltip>
      </nav>
      <aside v-if="!phone && !masked" class="sidebar">
        <AppTooltip v-if="sites?.length" :label="switchLabel"
          ><button
            ref="picker"
            class="picker"
            aria-haspopup="dialog"
            :aria-expanded="switching"
            :aria-label="switchLabel"
            @click="open"
          >
            <slot v-if="selected" name="avatar" :site="selected" /><IconWorld
              v-else
              aria-hidden="true"
            /><template v-if="!collapsed"
              ><span class="truncate">{{ selected?.name || t('shell.switch') }}</span
              ><IconSelector class="ml-auto" aria-hidden="true"
            /></template></button
        ></AppTooltip>
        <SidebarLinks :project="selected?.id" :detail="detail" :collapsed="collapsed" />
        <AppTooltip :label="collapsed ? t('shell.expand') : t('shell.collapse')">
          <button
            ref="menuButton"
            :aria-label="collapsed ? t('shell.expand') : t('shell.collapse')"
            :aria-expanded="!collapsed || drawer"
            class="toggle"
            @click="toggle"
          >
            <IconLayoutSidebar aria-hidden="true" />
          </button>
        </AppTooltip>
      </aside>
      <AppDialog v-if="!masked" v-model="drawer" drawer :title="t('shell.navigation')">
        <div class="flex items-center justify-between">
          <span v-if="!phone && selected" class="truncate font-semibold">{{ selected.name }}</span>
          <AppBrand v-else /><AppTooltip side="top" :label="t('shell.collapse')"
            ><button :aria-label="t('shell.collapse')" @click="drawer = false">
              <IconX aria-hidden="true" /></button
          ></AppTooltip>
        </div>
        <SidebarLinks :project="selected?.id" :detail="detail" @navigate="drawer = false" />
        <WorkspaceLinks
          :in-trash="inTrash"
          :trash-count="trashCount"
          :current="!creating && !detail && !inTrash"
          @navigate="drawer = false"
          @home="windowScroll"
        />
      </AppDialog>
      <header>
        <AppTooltip v-if="phone" side="top" :label="t('shell.expand')"
          ><button ref="menuButton" :aria-label="t('shell.expand')" @click="toggle">
            <IconMenu2 aria-hidden="true" /></button
        ></AppTooltip>
        <button
          v-if="phone && sites?.length && !masked"
          ref="picker"
          class="picker flex-1"
          aria-haspopup="dialog"
          :aria-expanded="switching"
          :aria-label="switchLabel"
          @click="open"
        >
          <slot v-if="selected" name="avatar" :site="selected" /><IconWorld
            v-else
            aria-hidden="true"
          /><span class="truncate">{{ selected?.name || t('shell.switch') }}</span
          ><IconChevronDown aria-hidden="true" />
        </button>
        <nav v-else :aria-label="t('shell.breadcrumb')">
          <NuxtLink
            v-if="creating || detail || inTrash"
            :to="{ path: '/projects', force: true }"
            class="hover:underline"
            >{{ t('shell.all') }}</NuxtLink
          >
          <span v-else aria-current="page">{{ t('shell.all') }}</span>
          <template v-if="creating || detail || inTrash"
            ><IconChevronRight aria-hidden="true" /><span aria-current="page">{{
              inTrash ? t('projects.trash') : detail ? t('projects.settings') : t('projects.new')
            }}</span></template
          >
        </nav>
        <AppTooltip v-if="phone" side="top" :label="t('shell.profile') + ' ' + email"
          ><ProfileButton
            ref="profileButton"
            compact
            :email="email"
            :aria-expanded="profile"
            @click="showProfile"
        /></AppTooltip>
      </header>
    </template>
    <AppTooltip v-else side="top" :label="t('shell.profile') + ' ' + email"
      ><ProfileButton
        ref="profileButton"
        compact
        class="setup-profile"
        :email="email"
        :aria-expanded="profile"
        @click="showProfile"
    /></AppTooltip>
    <ProfileMenu
      v-if="!masked && trigger && profile"
      v-model="profile"
      :trigger="trigger"
      :first-visit="firstVisit"
      :phone="phone"
      :theme="theme"
      :email="email"
      @logout="ask"
    >
      <template #default="{ close }"><slot name="theme" :close="close" /></template>
    </ProfileMenu>
    <AppDialog
      v-if="!masked && trigger"
      v-model="confirm"
      :return-focus="trigger"
      :title="t('shell.confirm')"
    >
      <h2>{{ t('shell.confirm') }}</h2>
      <p class="my-4">{{ t('shell.explanation') }}</p>
      <p v-if="message" role="alert">{{ message }}</p>
      <div class="flex justify-end gap-2">
        <button ref="cancel" @click="confirm = false">{{ t('shell.cancel') }}</button>
        <AppButton :busy="busy" @click="confirmLogout">{{ t('account.signOut') }}</AppButton>
      </div>
    </AppDialog>
    <slot />
    <SidebarLinks v-if="phone && !firstVisit && !masked" tabs />
  </div>
</template>
<style scoped>
.setup-profile {
  position: fixed;
  z-index: 2;
  top: max(12px, env(safe-area-inset-top));
  right: max(12px, env(safe-area-inset-right));
}
.workspace {
  --width: 198px;
  --actions: 58px;
  --workspace-offset: calc(var(--actions) + var(--width) + 2 * var(--sidebar-gap, 0px));
  margin-left: var(--workspace-offset);
  transition: margin-left 0.22s;
}
.rail {
  --width: 64px;
}
.picker {
  background: var(--surface);
  border: 1px solid var(--line);
  min-height: 44px;
}
.global-actions,
aside {
  position: fixed;
  inset: 0 auto 0 0;
  z-index: 3;
  display: flex;
  flex-direction: column;
  overflow: auto;
}
.global-actions {
  width: var(--actions);
  background: var(--canvas);
  align-items: center;
  gap: 4px;
  padding: 16px 0;
}
.global-actions :deep(svg.tabler-icon) {
  width: 20px;
  height: 20px;
}
.global-actions :deep(.brand) {
  margin-bottom: 8px;
}
aside {
  left: var(--actions);
  width: var(--width);
  transition: width 0.22s;
  font-size: var(--text-caption);
  line-height: var(--text-caption--line-height);
  background: var(--menu);
  border-right: 1px solid var(--line);
  padding: 12px 8px;
}
aside .picker {
  border: 0;
  background: transparent;
  font-weight: 650;
  padding: 0 8px;
}
.toggle {
  align-self: flex-start;
}
.rail .toggle {
  margin-top: auto;
}
.rail aside :deep(nav button),
.rail aside :deep(nav a) {
  justify-content: center;
}
header nav {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: var(--text-caption);
  line-height: var(--text-caption--line-height);
}
header nav a {
  display: flex;
  align-items: center;
  min-height: 44px;
}
header {
  justify-content: space-between;
  position: sticky;
  top: 0;
  display: flex;
  align-items: center;
  padding: 0 24px;
  height: var(--header-height, 64px);
  border-bottom: 1px solid var(--line);
  background: var(--surface);
  font-weight: 550;
  z-index: 2;
}
@media (max-width: 767px) {
  .workspace {
    --workspace-offset: 0px;
    padding: 0 0 calc(61px + env(safe-area-inset-bottom));
  }
  header {
    padding: env(safe-area-inset-top) max(8px, env(safe-area-inset-right)) 0
      max(8px, env(safe-area-inset-left));
    height: calc(var(--header-height, 64px) + env(safe-area-inset-top));
    gap: 8px;
  }
}
</style>
