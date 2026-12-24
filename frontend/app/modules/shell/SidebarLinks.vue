<script setup lang="ts">
import {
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
  current?: boolean
  collapsed?: boolean
}>()
const emit = defineEmits<{ navigate: [] }>()
const reports = [
  [IconLayoutDashboard, t('shell.overview')],
  [IconRoute, t('shell.sources')],
  [IconFiles, t('shell.pages')],
  [IconUsers, t('shell.audience')],
] as const
</script>
<template>
  <nav :class="{ tabs }" :aria-label="t('shell.navigation')">
    <p v-if="!tabs && !collapsed">{{ t('shell.analytics') }}</p>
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
    <p v-if="!tabs && !collapsed && project">{{ t('shell.manage') }}</p>
    <AppTooltip v-if="!tabs && project" :label="t('projects.settings')">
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
  <div v-if="!tabs && !collapsed" class="live">
    {{ t('account.live') }}
    <span>{{ t('shell.unavailable') }}</span>
  </div>
</template>
<style scoped>
nav p {
  color: var(--muted);
  font-size: 12px;
  line-height: 16px;
  margin: 16px 8px 4px;
}
nav:not(.tabs) button {
  padding: 0 8px;
}
nav button {
  width: 100%;
  justify-content: start;
  color: var(--muted);
}
a[aria-current],
button[aria-current] {
  font-weight: 600;
  color: var(--accent-text);
  background: var(--selection);
}
nav button[aria-disabled] {
  cursor: default;
}
.live {
  margin-top: auto;
  display: flex;
  justify-content: space-between;
  border-top: 1px solid var(--line);
  padding: 12px 8px;
  color: var(--muted);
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
  gap: 4px;
  padding: 0;
  font-size: 12px;
  line-height: 16px;
}
</style>
