<script setup lang="ts">
import { IconFolders, IconPlus, IconTrash } from '@tabler/icons-vue'
import { AppTooltip } from '~/shared/ui'
import { t } from '~/shared/i18n'

defineProps<{
  compact?: boolean
  current: boolean
  creating?: boolean
  inTrash?: boolean
  trashCount?: number
}>()
defineEmits<{ home: []; navigate: [] }>()
</script>
<template>
  <AppTooltip :disabled="!compact" :label="t('shell.all')">
    <button
      :class="{ expanded: !compact }"
      :aria-current="current ? 'page' : undefined"
      :aria-label="t('shell.all')"
      @click="$emit('home')"
    >
      <IconFolders aria-hidden="true" /><span v-if="!compact">{{ t('shell.all') }}</span>
    </button>
  </AppTooltip>
  <slot />
  <AppTooltip v-if="compact" :label="t('projects.new')">
    <!-- The list, trash and creation form are aliases of the same route. -->
    <NuxtLink
      :aria-current-value="creating ? 'page' : 'false'"
      :to="{ path: '/projects/new', force: true }"
      :aria-label="t('projects.new')"
    >
      <IconPlus aria-hidden="true" />
    </NuxtLink>
  </AppTooltip>
  <AppTooltip :disabled="!compact" :label="t('projects.trash')">
    <button
      :class="{ expanded: !compact }"
      :aria-current="inTrash ? 'page' : undefined"
      :aria-label="t('projects.trash') + (trashCount === undefined ? '' : ' ' + trashCount)"
      @click="
        $emit('navigate');
        $router.push({ path: '/projects/trash', force: true })
      "
    >
      <IconTrash aria-hidden="true" /><span v-if="!compact">{{ t('projects.trash') }}</span>
      <span
        v-if="trashCount !== undefined"
        class="ml-auto tabular-nums"
        :class="{ count: compact }"
        >{{ trashCount }}</span
      >
    </button>
  </AppTooltip>
</template>
<style scoped>
button,
a {
  display: flex;
  position: relative;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: var(--radius-lg);
}
.expanded {
  width: 100%;
  justify-content: start;
}
a:hover,
[aria-current='page'] {
  background: var(--surface);
}
.count {
  position: absolute;
  top: 0;
  right: 0;
  padding: 0 4px;
  border-radius: var(--radius-lg);
  background: var(--menu);
  font-size: 12px;
  line-height: 16px;
}
</style>
