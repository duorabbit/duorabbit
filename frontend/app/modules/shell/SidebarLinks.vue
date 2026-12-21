<script setup lang="ts">
import {
  IconTrash,
  IconFolders,
  IconSettings,
  IconLayoutDashboard,
  IconUsers,
  IconFiles,
  IconRoute,
} from '@tabler/icons-vue'
import { AppTooltip } from '~/shared/ui'
import { t } from '~/shared/i18n'
defineProps<{
  tabs?: boolean
  detail?: boolean
  project?: string
  inTrash?: boolean
  trashCount?: number
  current: boolean
  collapsed?: boolean
}>()
const emit = defineEmits<{ navigate: []; home: [] }>()
const reports = [
  [IconLayoutDashboard, t('shell.overview')],
  [IconRoute, t('shell.sources')],
  [IconFiles, t('shell.pages')],
  [IconUsers, t('shell.audience')],
] as const
</script>
<template>
  <nav :class="{ tabs }" :aria-label="t('shell.navigation')">
    <AppTooltip
      v-for="[icon, label] in reports"
      :key="label"
      :label="t('shell.soon', { report: label })"
    >
      <button aria-disabled="true" :aria-label="label">
        <component :is="icon" aria-hidden="true" /><span v-if="!collapsed">{{ label }}</span>
      </button></AppTooltip
    >
    <button
      v-if="tabs"
      :disabled="!project"
      :aria-current="current ? 'page' : undefined"
      @click="navigateTo('/projects/' + project + '/settings')"
    >
      <IconSettings aria-hidden="true" />{{ t('settings.title') }}
    </button>
    <AppTooltip v-if="!tabs && project" :disabled="!collapsed" :label="t('projects.settings')">
      <NuxtLink
        class="flex min-h-11 items-center gap-2 rounded-lg px-2"
        :aria-label="t('projects.settings')"
        :aria-current="detail ? 'page' : undefined"
        :to="'/projects/' + project + '/settings'"
        @click="emit('navigate')"
      >
        <IconSettings aria-hidden="true" /><span v-if="!collapsed">{{
          t('projects.settings')
        }}</span>
      </NuxtLink></AppTooltip
    >
  </nav>
  <div v-if="!tabs" class="mt-auto">
    <div v-if="!collapsed" class="live">
      {{ t('account.live') }}
      <div class="text-xl">{{ t('shell.unavailable') }}</div>
    </div>
    <AppTooltip :disabled="!collapsed" :label="t('shell.all')"
      ><button
        :aria-current="current ? 'page' : undefined"
        :aria-label="t('shell.all')"
        @click="emit('home')"
      >
        <IconFolders aria-hidden="true" /><span v-if="!collapsed">{{ t('shell.all') }}</span>
      </button></AppTooltip
    >
    <AppTooltip :disabled="!collapsed" :label="t('projects.trash')"
      ><button
        :aria-current="inTrash ? 'page' : undefined"
        :aria-label="t('projects.trash') + (trashCount === undefined ? '' : ' ' + trashCount)"
        @click="
          emit('navigate');
          $router.push({ path: '/projects/trash', force: true })
        "
      >
        <IconTrash aria-hidden="true" /><span v-if="!collapsed">{{ t('projects.trash') }}</span
        ><span v-if="trashCount !== undefined" class="ml-auto">{{ trashCount }}</span>
      </button></AppTooltip
    >
  </div>
</template>
<style scoped>
nav button,
div > button {
  width: 100%;
  justify-content: start;
  color: var(--muted);
}
a[aria-current],
button[aria-current] {
  color: var(--accent-text);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
}
nav button[aria-disabled] {
  cursor: default;
}
.live {
  padding: 14px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
  margin-bottom: 12px;
}
.tabs {
  position: fixed;
  inset: auto 0 0;
  z-index: 2;
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  padding: 0 env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left);
  background: var(--surface);
  border-top: 1px solid var(--line);
}
.tabs button {
  flex-direction: column;
  justify-content: center;
  height: 60px;
  gap: 3px;
  padding: 0;
  font-size: 11px;
}
</style>
