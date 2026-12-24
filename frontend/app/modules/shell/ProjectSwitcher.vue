<script setup lang="ts">
import type { SidebarProject } from './project'
import { IconCheck, IconFolders, IconPlus, IconSettings, IconX } from '@tabler/icons-vue'
import { AppDialog } from '~/shared/ui'
import { t } from '~/shared/i18n'
const props = defineProps<{
  phone: boolean
  detail: boolean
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
const matches = computed(() => {
  const term = query.value.trim().toLowerCase()
  if (!term) {
    const ids = props.current ? [props.current, ...props.recent] : props.recent
    return [...new Set(ids)]
      .flatMap((id) => props.sites.filter((site) => site.id === id))
      .slice(0, 5)
  }
  return props.sites.filter((site) =>
    [site.name, ...site.allowed_domains].some((value) => value.toLowerCase().includes(term)),
  )
})
function move(event: KeyboardEvent) {
  const panel = event.currentTarget
  if (!(panel instanceof HTMLElement)) return
  const buttons = Array.from(panel.querySelectorAll<HTMLElement>('button, a'))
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
        @keydown.enter.prevent="select(matches[0]?.id)"
      />
      <p v-if="!query.trim() && matches.length" class="mt-3 text-sm text-(--muted)">
        {{ t('shell.recent') }}
      </p>
      <div class="my-2 max-h-[35dvh] overflow-y-auto">
        <button
          v-for="site in matches"
          :key="site.id"
          :aria-current="site.id === current || undefined"
          @click="select(site.id)"
        >
          <slot name="avatar" :site="site" />
          <span class="min-w-0 wrap-anywhere"
            >{{ site.name }}<small>{{ site.allowed_domains.join(', ') }}</small
            ><small>{{ site.id }}</small></span
          >
          <IconCheck v-if="site.id === current" aria-hidden="true" class="ml-auto" />
        </button>
        <p v-if="query.trim() && !matches.length" role="status">{{ t('projects.noMatches') }}</p>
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
        @click="
          open = false;
          emit('home')
        "
      >
        <IconFolders aria-hidden="true" />{{ t('shell.all') }}
      </button>
      <button
        @click="
          open = false;
          emit('create')
        "
      >
        <IconPlus aria-hidden="true" />{{ t('projects.submit') }}
      </button>
    </div>
    <button v-if="phone" class="close" :aria-label="t('settings.close')" @click="open = false">
      <IconX aria-hidden="true" />
    </button>
  </AppDialog>
</template>
<style scoped>
button {
  width: 100%;
  justify-content: start;
  text-align: left;
  min-height: 44px;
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
