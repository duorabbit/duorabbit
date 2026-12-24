<script setup lang="ts">
import type { ProjectOrder, SidebarProject } from './project'
import {
  IconPin,
  IconPinFilled,
  IconChevronUp,
  IconChevronDown,
  IconFolders,
  IconPlus,
  IconSettings,
  IconX,
} from '@tabler/icons-vue'
import { AppTooltip, AppDialog } from '~/shared/ui'
import { t } from '~/shared/i18n'
const props = defineProps<{
  phone: boolean
  detail: boolean
  order: ProjectOrder
  recent: string[]
  sites: SidebarProject[]
  current?: string
  anchor?: DOMRect
  previous?: HTMLElement
}>()
const emit = defineEmits<{ home: []; create: [] }>()
const open = defineModel<boolean>({ required: true })
const query = ref('')
watch(open, () => {
  query.value = ''
})
const term = computed(() => query.value.trim().toLowerCase())
const groups = computed(() => {
  const { pins, custom } = props.order
  const matches = props.sites.filter(
    (site) =>
      !term.value ||
      [site.name, ...site.allowed_domains].some((value) =>
        value.toLowerCase().includes(term.value),
      ),
  )
  const pinned = matches.filter((site) => pins.includes(site.id))
  const remaining = matches.filter((site) => !pins.includes(site.id))
  const groups = [
    {
      title: t('shell.pinned', { count: pins.length, limit: props.order.limit }),
      pinned: true,
      sites: pinned,
    },
  ]
  if (custom || term.value) {
    groups.push({
      title: t(custom ? 'shell.custom' : 'projects.title'),
      pinned: false,
      sites: remaining,
    })
  } else {
    const recent = props.recent.flatMap((id) => remaining.find((site) => site.id === id) ?? [])
    groups.push(
      { title: t('shell.recent'), pinned: false, sites: recent },
      {
        title: recent.length || pinned.length ? t('shell.others') : t('projects.title'),
        pinned: false,
        sites: remaining.filter((site) => !recent.includes(site)),
      },
    )
  }
  return groups.filter((group) => group.sites.length)
})
async function change(id: string, step: -1 | 0 | 1) {
  if (step) props.order.move(id, step)
  else props.order.pin(id)
  await nextTick()
  const row = document.getElementById('switch-' + id)
  row?.scrollIntoView({ block: 'nearest' })
  const button = row?.querySelector<HTMLButtonElement>(
    step < 0 ? '.up' : step > 0 ? '.down' : '.pin',
  )
  if (button && !button.disabled) button.focus()
  else row?.querySelector<HTMLButtonElement>('.choose')?.focus()
}
function label(site: SidebarProject) {
  return [site.name, site.id].join(' ')
}
function move(event: KeyboardEvent) {
  const panel = event.currentTarget
  if (!(panel instanceof HTMLElement)) return
  const buttons = Array.from(panel.querySelectorAll<HTMLElement>('.choose, .destination, a'))
  const index = buttons.findIndex((button) => button === event.target)
  const next = event.key === 'ArrowDown' ? index + 1 : index <= 0 ? buttons.length - 1 : index - 1
  buttons[next % buttons.length]?.focus()
}
function select(id?: string) {
  if (!id) return
  open.value = false
  void navigateTo('/projects/' + id + '/settings')
}
</script>
<template>
  <AppDialog v-model="open" :anchor="anchor" :return-focus="previous" :title="t('shell.switch')">
    <div @keydown.down.prevent="move" @keydown.up.prevent="move">
      <h2 class="mb-3 max-md:pr-11">{{ t('shell.switch') }}</h2>
      <input
        v-model="query"
        type="search"
        class="min-h-11 w-full inset-field px-3"
        :aria-label="t('projects.search')"
        :placeholder="t('projects.searchHint')"
        @keydown.enter.prevent="select(groups[0]?.sites[0]?.id)"
      />
      <div class="modes">
        <button :aria-pressed="!order.custom" @click="order.mode(false)">
          {{ t('shell.recentMode') }}
        </button>
        <button :aria-pressed="order.custom" @click="order.mode(true)">
          {{ t('shell.custom') }}
        </button>
      </div>
      <small v-if="order.pins.length === order.limit" role="status">{{ t('shell.limit') }}</small>
      <div class="results my-2 overflow-y-auto">
        <div v-for="group in groups" :key="group.title" role="group" :aria-label="group.title">
          <small class="px-1 py-1">{{ group.title }}</small>
          <div
            v-for="(site, index) in group.sites"
            :id="'switch-' + site.id"
            :key="site.id"
            class="row"
          >
            <button
              class="choose"
              :aria-current="site.id === current || undefined"
              @click="select(site.id)"
            >
              <slot name="avatar" :site="site" />
              <span class="min-w-0 truncate"
                >{{ site.name }}<small class="truncate">{{ site.allowed_domains.join(', ') }}</small
                ><small>{{ site.id }}</small></span
              >
            </button>
            <template v-if="order.custom && !term">
              <AppTooltip side="top" :label="t('shell.up', { name: label(site) })"
                ><button
                  :aria-label="t('shell.up', { name: label(site) })"
                  :disabled="!index"
                  class="up"
                  @click="change(site.id, -1)"
                >
                  <IconChevronUp aria-hidden="true" /></button
              ></AppTooltip>
              <AppTooltip side="top" :label="t('shell.down', { name: label(site) })"
                ><button
                  :aria-label="t('shell.down', { name: label(site) })"
                  :disabled="index + 1 === group.sites.length"
                  class="down"
                  @click="change(site.id, 1)"
                >
                  <IconChevronDown aria-hidden="true" /></button
              ></AppTooltip>
            </template>
            <AppTooltip
              side="top"
              :label="t(group.pinned ? 'shell.unpin' : 'shell.pin', { name: label(site) })"
              ><button
                :aria-label="t(group.pinned ? 'shell.unpin' : 'shell.pin', { name: label(site) })"
                class="pin"
                :disabled="!group.pinned && order.pins.length === order.limit"
                @click="change(site.id, 0)"
              >
                <IconPinFilled v-if="group.pinned" aria-hidden="true" /><IconPin
                  v-else
                  aria-hidden="true"
                /></button
            ></AppTooltip>
          </div>
        </div>
        <p v-if="term && !groups.length" role="status">{{ t('projects.noMatches') }}</p>
      </div>
      <hr class="border-(--line)" />
      <NuxtLink
        v-if="phone && current"
        class="flex min-h-11 items-center gap-2 rounded-lg px-3"
        :to="'/projects/' + current + '/settings'"
        :aria-current="detail ? 'page' : undefined"
        @click="open = false"
      >
        <IconSettings aria-hidden="true" />{{ t('projects.settings') }}
      </NuxtLink>
      <button
        class="destination"
        @click="
          open = false;
          emit('home')
        "
      >
        <IconFolders aria-hidden="true" />{{ t('shell.all') }}
      </button>
      <button
        class="destination"
        @click="
          open = false;
          emit('create')
        "
      >
        <IconPlus aria-hidden="true" />{{ t('projects.submit') }}
      </button>
    </div>
    <AppTooltip v-if="phone" side="top" :label="t('settings.close')"
      ><button class="close" :aria-label="t('settings.close')" @click="open = false">
        <IconX aria-hidden="true" /></button
    ></AppTooltip>
  </AppDialog>
</template>
<style scoped>
button {
  width: 100%;
  justify-content: start;
  text-align: left;
  min-height: 44px;
}
.results {
  max-height: 35dvh;
  scroll-padding: 5px;
  padding-inline: 4px;
}
@media (min-width: 768px) {
  .results {
    max-height: clamp(120px, 70dvh - 315px, 35dvh);
  }
}
.modes,
.row {
  display: flex;
  align-items: center;
}
.modes {
  margin-top: 8px;
  background: var(--field);
  border-radius: var(--radius-lg);
  padding: 3px;
}
.modes button,
.row button:not(.choose) {
  justify-content: center;
  padding: 0;
}
.modes [aria-pressed='true'] {
  background: var(--surface);
  box-shadow:
    0 0 0 1px var(--line),
    0 1px 3px #0001;
}
.row button:not(.choose) {
  width: 44px;
  flex: none;
}
.choose {
  min-width: 0;
  padding: 6px;
}
.close {
  position: absolute;
  top: 4px;
  right: max(8px, env(safe-area-inset-right));
  width: 44px;
  justify-content: center;
}
button[aria-current],
a[aria-current='page'] {
  background: var(--selection);
  color: var(--accent-text);
}
small {
  display: block;
  color: var(--muted);
}
</style>
