<script setup lang="ts">
import { loadRouteLocation } from 'vue-router'
import { maskKey } from '~/shared/ui/maskKey'
import { setupTransition } from '~/shared/ui/setupTransition'
import { useAccess } from '~/modules/account'
import {
  useProjectVisits,
  clearProjectSelection,
  useProjectUpdates,
  provideTrackingDeadlines,
} from '~/modules/projects'
import { PersonalSettings, ThemePicker, useAppearance } from '~/modules/settings'
import { AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
import { isPersonalSettings } from '~/shared/routes'
const appearanceStore = useAppearance()
useHead(() => ({
  htmlAttrs: {
    style: appearanceStore.typography,
    'data-motion': appearanceStore.motion,
    'data-density': appearanceStore.density,
    'data-sidebar': appearanceStore.sidebar,
    class: `theme-${appearanceStore.palette} accent-${appearanceStore.accent} data-${appearanceStore.dataColor}`,
  },
}))
const router = useRouter()
const route = router.currentRoute
const catalog = computed(() => import.meta.dev && route.value.name === 'components')
const onboarding = ref(false)
const { access, masked, session, retry, online, error } = useAccess(
  () => !catalog.value,
  () => {
    onboarding.value = route.value.name === 'setup'
  },
  clearProjectSelection,
)
provide(maskKey, masked)
const bridge = useTemplateRef<HTMLElement>('bridge')
provide(
  setupTransition,
  computed(() => (onboarding.value ? bridge.value : null)),
)
watch(onboarding, (active) => {
  if (!active) bridge.value?.replaceChildren()
})
provideTrackingDeadlines(session)
useProjectUpdates()
useProjectVisits()
watch(
  access,
  (current, previous) => {
    if (
      current &&
      (current.screen !== 'projects' ||
        (previous &&
          (previous.screen !== 'projects' || current.user.email !== previous.user.email)))
    )
      clearProjectSelection()
  },
  { flush: 'sync' },
)
const publicPage = computed(() => route.value.name === 'not-found' || catalog.value)
const settings = computed(() => isPersonalSettings(route.value.name))
let savedScroll: number | undefined
function projectLocation(path: string) {
  return { ...router.resolve(path), name: 'projects' }
}
const background = shallowRef(projectLocation('/'))
// A bookmark can open Settings before the router has loaded the project page.
const projectsReady = ref(false)
void loadRouteLocation(background.value).then(() => {
  projectsReady.value = true
})
watch(
  session,
  () => {
    onboarding.value = false
    savedScroll = undefined
    background.value = projectLocation('/')
  },
  { flush: 'sync' },
)
watch(route, (current, previous) => {
  if (isPersonalSettings(current.name) && previous.name === 'projects') {
    background.value = projectLocation(previous.fullPath)
    savedScroll = window.scrollY
  }
  if (current.path !== '/projects/new') onboarding.value = false
})
watch(
  [settings, masked],
  async () => {
    await nextTick()
    if (masked.value || savedScroll === undefined) return
    // Hiding the project during an access check collapses the document behind Settings.
    if (projectRoute.value.fullPath === background.value.fullPath) window.scrollTo(0, savedScroll)
    if (!settings.value) savedScroll = undefined
  },
  { flush: 'post' },
)
// A bookmark has no in-app entry for Back. Vue Router preserves back across reloads.
watchEffect(() => {
  if (!settings.value || access.value?.screen !== 'projects' || masked.value) return
  const history = router.options.history
  if (history.state.current !== route.value.fullPath) return
  const back = history.state.back
  if (typeof back === 'string' && router.resolve(back).name === 'projects') {
    background.value = projectLocation(back)
    return
  }
  history.replace('/')
  history.push(route.value.fullPath)
})
const projectRoute = computed(() => (settings.value ? background.value : route.value))

watchEffect(() => {
  const current = route.value
  const screen = access.value?.screen
  if (!screen || publicPage.value || masked.value) return
  if (screen === 'projects' && onboarding.value && current.name === 'setup') {
    void router.replace('/projects/new')
    return
  }
  if (screen === 'projects' && current.name === 'login') {
    const target = current.query.returnTo
    if (
      typeof target === 'string' &&
      /^\/(?:projects(?:\/(?:new|trash|[a-z0-9]+\/settings))?|settings\/(?:appearance|account))(?:[?#]|$)/.test(
        target,
      )
    ) {
      void router.replace(target)
      return
    }
  }
  if (screen === 'projects' && (settings.value || current.name === 'projects')) return
  if (current.path === '/' + screen) return
  const bookmark =
    screen === 'login' &&
    (settings.value || (current.name === 'projects' && current.path !== '/')) &&
    !session.value
  void router.replace({
    path: screen === 'projects' ? '/' : '/' + screen,
    query: bookmark ? { returnTo: current.fullPath } : {},
  })
})
const failure = useTemplateRef<HTMLElement>('failure')
watchPostEffect(() => {
  if (masked.value) failure.value?.querySelector('button')?.focus()
})
</script>
<template>
  <NuxtPage v-if="publicPage" />
  <main v-else :class="{ pending: masked || !access }">
    <div v-show="!masked" ref="bridge" inert class="empty:hidden" />
    <p v-if="!online" role="status" class="offline">{{ t('common.offline') }}</p>
    <p v-if="online && !error && (!access || masked)" role="status">{{ t('common.loading') }}</p>
    <section v-if="error" ref="failure">
      <p role="alert">{{ t(error) }}</p>
      <AppButton @click="retry">{{ t('common.retry') }}</AppButton>
    </section>
    <div
      v-if="access && (route.name === access.screen || (access.screen === 'projects' && settings))"
      v-show="!masked"
      :key="session"
      :inert="masked"
    >
      <p v-if="'notice' in access && access.notice" role="alert" class="px-16 pt-5 text-center">
        {{ access.notice }}
      </p>
      <template v-if="access.screen === 'projects'">
        <div :inert="settings">
          <NuxtPage
            v-if="!settings || projectsReady"
            keepalive
            :route="projectRoute"
            v-bind="{
              projectRoute,
              behindSettings: settings,
              email: access.user.email,
              masked,
              firstVisit: onboarding && projectRoute.path === '/projects/new',
            }"
          />
        </div>
        <PersonalSettings v-if="settings" :masked="masked">
          <RouterView
            v-bind="route.name === 'settings-account' ? { email: access.user.email } : {}"
          />
        </PersonalSettings>
      </template>
      <NuxtPage v-else />
    </div>
  </main>
  <ThemePicker :key="session" :masked="masked || access?.screen === 'projects'" />
</template>
<style scoped>
.offline {
  position: fixed;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 10;
  background: var(--text);
  color: var(--surface);
  padding: 4px 12px;
  border-radius: 20px;
  pointer-events: none;
}
.pending {
  display: grid;
  place-content: center;
  text-align: center;
  padding: 68px 24px;
}
.pending button {
  margin: 16px auto 0;
}
</style>

<style>
@import 'tailwindcss';
@import '@fontsource-variable/geist';
@import '@fontsource-variable/inter';
@import '@fontsource-variable/manrope';
@import '@fontsource-variable/plus-jakarta-sans';
@import '@fontsource-variable/dm-sans';
@import '@fontsource-variable/geist-mono';
@import '@fontsource-variable/jetbrains-mono';
@import '@fontsource-variable/roboto-mono';

@theme {
  --radius-lg: 7px;
  --radius-xl: 12px;
  --text-caption: 13px;
  --text-caption--line-height: 18px;
  --text-metric: 32px;
  --text-metric--line-height: 38px;
}
:root {
  color-scheme: light dark;
  --field-gap: 20px;
}
:root,
.theme-preview {
  --canvas: light-dark(#dfe2e7, #111);
  --menu: light-dark(#f8f8f9, #202020);
  --surface: light-dark(#fff, #252525);
  --text: light-dark(#202020, #f6f6f6);
  --muted: light-dark(#6c6c73, #b7b7b7);
  --line: light-dark(#e7e7eb, #383838);
  --wash: light-dark(#f1f2f4, #333);
  --field: color-mix(in srgb, var(--surface) 65%, var(--wash));
  --field-edge: light-dark(#d3d4d9, #464646);
  --field-shadow: inset 0 1px 2px #1515250b, 0 1px 0 white, 0 1px 3px #1515250b;
  --field-ring: light-dark(#77778026, #ffffff21);
  --panel-shadow: 0 3px 6px light-dark(#132a4817, #0003), 0 1px 2px #14234212, 0 0 0 1px #14234209;
  --menu-shadow:
    0 1px 2px #14234213, 0 0 0 1px #1423420a, inset 0 1px light-dark(#ffffffd9, #ffffff12);
  --overlay-shadow: 0 6px 24px light-dark(#0002, #0006);
  --neutral-selection: light-dark(#e9e9e9, #393939);
  --selection: color-mix(in srgb, var(--accent) 10%, var(--surface));
  --warning: light-dark(#87430f, #ffb677);
  --success: light-dark(#166747, #7fd4ab);
  --series-secondary: light-dark(#536bd6, #93a6ff);
  --error: light-dark(#bd342d, #ff998d);
  --focus: var(--accent-text);
  --mast: #202329;
  --face: 'Geist Variable', sans-serif;
}
:root,
.theme-preview,
.tone {
  --accent: light-dark(#007974, #48dfc5);
  --on-accent: light-dark(white, #0f201e);
  --accent-text: var(--accent);
}
:root,
.theme-preview,
.series {
  --series-primary: light-dark(var(--series-light), var(--series-dark));
}
.data-tangerine {
  --series-light: #d75b18;
  --series-dark: #ff8c45;
}
.data-violet {
  --series-light: #6752e3;
  --series-dark: #b8a1ff;
}
.data-cobalt {
  --series-light: #245bdb;
  --series-dark: #8bb6ff;
}
.data-turquoise {
  --series-light: #07877e;
  --series-dark: #48dfc5;
}
.accent-orange {
  --accent: light-dark(#c24d06, #c34c04);
  --on-accent: white;
  --accent-text: light-dark(#ac4000, #ffab74);
}
.accent-lime {
  --accent: light-dark(#577708, #c6ff00);
}
.accent-blue {
  --accent: light-dark(#275ddb, #8bb6ff);
}
.accent-violet {
  --accent: light-dark(#7145d0, #b8a1ff);
}
.accent-mono {
  --accent: light-dark(#202023, #fff);
  --on-accent: light-dark(#fff, #181818);
  --selection: var(--neutral-selection);
}
.theme-light,
.theme-snow,
.theme-paper {
  color-scheme: light;
}
.theme-graphite,
.theme-black,
.theme-warm {
  color-scheme: dark;
  --field-shadow: inset 0 2px 4px #0004, 0 1px 0 #ffffff1c;
}
.theme-snow {
  --canvas: #f3f3f3;
  --menu: #fff;
  --text: #181818;
  --muted: #686868;
  --line: #e6e6e6;
  --neutral-selection: #ededed;
}
.theme-paper {
  --canvas: #e9e3d8;
  --menu: #f9f5ec;
  --surface: #fffdf6;
  --text: #302c25;
  --muted: #746b5d;
  --line: #e8e1d4;
  --neutral-selection: #ede7da;
  --wash: #eee8da;
  --field-edge: #dad2c3;
}
.theme-black {
  --canvas: #000;
  --menu: #101010;
  --surface: #0c0c0c;
  --line: #282828;
  --neutral-selection: #292929;
  --wash: #222;
  --field-edge: #393939;
}
.theme-warm {
  --canvas: #151310;
  --menu: #211f1b;
  --surface: #282521;
  --line: #403c36;
  --neutral-selection: #413d37;
  --wash: #36332e;
  --field-edge: #514a42;
}
body {
  background: var(--surface);
  color: var(--text);
  font: 14px/20px var(--face);
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}
main {
  min-height: 100dvh;
}
h1,
h2 {
  font-size: 18px;
  line-height: 24px;
  letter-spacing: -0.035em;
  font-weight: 600;
}
button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  border-radius: var(--radius-lg);
  min-height: 44px;
  min-width: 44px;
  padding: 0 12px;
  font-weight: 500;
  transition: background 0.18s;
}
button:disabled {
  cursor: default;
  opacity: 0.6;
}
button:enabled:hover {
  background-color: color-mix(in srgb, currentColor 7%, transparent);
}
:focus-visible,
.preview-focus {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.inset-field {
  background: var(--field);
  border: 1px solid var(--field-edge);
  border-radius: var(--radius-lg);
  box-shadow: var(--field-shadow);
  transition:
    box-shadow 0.14s,
    border-color 0.14s,
    background-color 0.14s;
}
.inset-field:enabled:hover {
  background-color: var(--field);
  --field-edge: var(--muted);
}
.inset-field:enabled:focus {
  background-color: var(--surface);
  --field-edge: var(--text);
  box-shadow: 0 0 0 3px var(--field-ring);
  outline: 2px solid transparent;
}
.inset-field[aria-invalid='true'] {
  --field-ring: color-mix(in srgb, var(--error) 16%, transparent);
  border-color: var(--error);
}
.tabler-icon {
  width: 18px;
  height: 18px;
  flex: none;
  stroke-width: 1.65;
}
html[data-density='compact'] {
  --page-padding: 32px;
  --section-gap: 16px;
  --field-gap: 12px;
  --row-padding: 8px;
  --settings-padding: 4px;
  --header-height: 52px;
}
@media (min-width: 768px) {
  html[data-sidebar='floating'] {
    --sidebar-gap: 8px;
  }
  [data-sidebar='floating'] main:has(.workspace) {
    background: var(--canvas);
    padding: var(--sidebar-gap) var(--sidebar-gap) var(--sidebar-gap) 0;
  }
  [data-sidebar='floating'] .workspace {
    min-height: calc(100dvh - 2 * var(--sidebar-gap));
    border-radius: var(--radius-xl);
    background: var(--surface);
    box-shadow: var(--panel-shadow);
  }
  [data-sidebar='floating'] .workspace > header {
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
  }
  [data-sidebar='floating'] .sidebar {
    margin: var(--sidebar-gap);
    border-radius: var(--radius-xl);
    border: none;
    box-shadow: var(--menu-shadow);
  }
}
html[data-motion='on'] {
  &,
  *,
  *::before,
  *::after {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
}
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
}
</style>
