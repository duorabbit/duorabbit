<script setup lang="ts">
import { IconChevronDown } from '@tabler/icons-vue'
import { AppTooltip } from '~/shared/ui'
import { t } from '~/shared/i18n'
import type { SidebarProject } from './project'

const props = defineProps<{ sites: SidebarProject[]; pins: string[]; current?: string }>()
const extra = computed(() => props.sites.slice(5))
const selected = computed(() => extra.value.findIndex((site) => site.id === props.current))
const expanded = ref(false)
const revealed = ref(false)
watch(
  expanded,
  () => {
    revealed.value = true
  },
  { once: true },
)
const toggle = useTemplateRef<HTMLButtonElement>('toggle')
const list = useTemplateRef<HTMLDivElement>('list')
const action = computed(() => t(expanded.value ? 'shell.less' : 'shell.more'))

function label(site: SidebarProject) {
  const name = [site.name, site.allowed_domains[0] || site.id].join(' · ')
  return props.pins.includes(site.id) ? t('shell.pinnedName', { name }) : name
}
function collapse() {
  expanded.value = false
  toggle.value?.focus()
}
watch(
  selected,
  (index) => {
    if (index >= 0) expanded.value = true
  },
  { immediate: true },
)
watchPostEffect(() => {
  const row = list.value?.children[selected.value]
  if (expanded.value && row instanceof HTMLElement && list.value) {
    list.value.scrollTop = row.offsetTop
  }
})
</script>
<template>
  <div role="group" :aria-label="t('shell.quick')">
    <AppTooltip v-for="site in sites.slice(0, 5)" :key="site.id" :label="label(site)">
      <button
        :class="{ pinned: pins.includes(site.id) }"
        :aria-label="label(site)"
        :aria-current="site.id === current || undefined"
        @click="$router.push('/projects/' + site.id + '/settings')"
      >
        <slot :site="site" />
      </button>
    </AppTooltip>
  </div>
  <template v-if="extra.length">
    <div
      ref="list"
      class="extra"
      :class="{ expanded }"
      :style="{ '--rows': extra.length }"
      :aria-hidden="!expanded"
      :inert="!expanded"
      @keydown.esc="collapse"
    >
      <AppTooltip v-for="(site, index) in extra" :key="site.id" :label="label(site)">
        <button
          :style="{ '--index': index }"
          :aria-label="label(site)"
          :aria-current="site.id === current || undefined"
          @click="$router.push('/projects/' + site.id + '/settings')"
        >
          <slot v-if="revealed" :site="site" />
        </button>
      </AppTooltip>
    </div>
    <AppTooltip :label="action">
      <button
        ref="toggle"
        :aria-label="action"
        :aria-expanded="expanded"
        :class="{ hiddenActive: !expanded && selected >= 0 }"
        @click="expanded = !expanded"
        @keydown.esc="collapse"
      >
        <IconChevronDown aria-hidden="true" />
      </button>
    </AppTooltip>
  </template>
</template>
<style scoped>
button {
  position: relative;
  width: 44px;
  padding: 0;
}
.pinned::after {
  content: '';
  position: absolute;
  top: 6px;
  right: 6px;
  width: 10px;
  height: 10px;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--accent);
}
[aria-current],
[aria-expanded] {
  background: var(--surface);
}
[aria-current]::before,
.hiddenActive::before {
  content: '';
  position: absolute;
  left: 0;
  height: 20px;
  width: 3px;
  border-radius: 2px;
  background: var(--text);
}
.hiddenActive::before {
  inset: 5px 5px auto auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.extra {
  position: relative;
  width: 100%;
  flex: none;
  height: 0;
  overflow: hidden;
  scrollbar-width: none;
  overscroll-behavior: contain;
  transition: height 0.28s cubic-bezier(0.22, 0.8, 0.26, 1);
}
.extra.expanded {
  height: min(calc(44px * var(--rows)), max(88px, 100dvh - 540px));
  overflow-y: auto;
}
.extra button {
  margin: auto;
  opacity: 0;
  transform: translateY(-6px);
  transition:
    opacity 0.12s,
    transform 0.14s;
  outline-offset: -2px;
}
.expanded button {
  opacity: 1;
  transform: none;
  transition:
    opacity 0.17s,
    transform 0.21s;
  transition-delay: calc(22ms * min(var(--index), 5));
}
svg {
  transition: transform 0.2s;
}
[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
</style>
