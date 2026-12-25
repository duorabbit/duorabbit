<script setup lang="ts">
import { IconDots, IconTrash } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import { AppDialog, AppButton, AppTooltip } from '~/shared/ui'
import { useTrash } from './trash'
import type { Project } from './project'
defineProps<{ project: Project }>()
const { confirm, disabled, target } = useTrash()
const open = ref(false)
const trigger = useTemplateRef<HTMLButtonElement>('trigger')
</script>
<template>
  <AppTooltip side="top" :label="t('projects.actions')">
    <button
      ref="trigger"
      class="relative"
      :aria-label="t('projects.actions')"
      aria-haspopup="dialog"
      @click="open = true"
    >
      <IconDots aria-hidden="true" />
    </button>
  </AppTooltip>
  <AppDialog
    v-if="open"
    v-model="open"
    :return-focus="trigger ?? undefined"
    :title="t('projects.actions')"
    @close-auto-focus="target && $event.preventDefault()"
  >
    <h2>{{ project.name }}</h2>
    <p>{{ project.allowed_domains.join(', ') || t('projects.allDomains') }}</p>
    <code>{{ project.id }}</code>
    <NuxtLink
      class="my-2 flex min-h-11 items-center underline"
      :to="`/projects/${project.id}/settings`"
      >{{ t('projects.settings') }}</NuxtLink
    >
    <AppButton
      variant="ghost"
      :disabled="disabled"
      @click="
        open = false;
        confirm(project, trigger)
      "
      ><IconTrash aria-hidden="true" />{{ t('projects.delete') }}</AppButton
    >
  </AppDialog>
</template>
