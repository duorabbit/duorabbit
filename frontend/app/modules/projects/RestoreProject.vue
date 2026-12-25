<script setup lang="ts">
import { dateTime, t } from '~/shared/i18n'
import { AppButton } from '~/shared/ui'
import { useTrash } from './trash'
import type { Project } from './project'
const props = defineProps<{ project: Project }>()
const { change, confirm, pending, disabled, expired } = useTrash()
const deadline = computed(() => new Date(props.project.delete_at ?? 0))
const now = ref(Date.now())
watch(
  deadline,
  (date, _, cleanup) => {
    let timer: number
    function tick() {
      now.value = Date.now()
      const left = date.getTime() - now.value
      if (left <= 0) {
        expired(props.project.id)
        return
      }
      timer = window.setTimeout(tick, left % 60000 || 60000)
    }
    if (date.getTime() > Date.now()) tick()
    else now.value = Date.now()
    cleanup(() => {
      window.clearTimeout(timer)
    })
  },
  { immediate: true },
)
const remaining = computed(() => {
  const minutes = Math.ceil((deadline.value.getTime() - now.value) / 60000)
  if (minutes <= 0) return t('projects.expired')
  if (minutes > 1440) return t('projects.days', { count: Math.ceil(minutes / 1440) })
  if (minutes > 60) return t('projects.hours', { count: Math.ceil(minutes / 60) })
  return minutes === 1 ? t('projects.minute') : t('projects.minutes', { count: minutes })
})
</script>
<template>
  <p class="my-2 text-sm text-(--muted)">
    {{ t('projects.deadline') }}
    <time :datetime="project.delete_at"
      >{{ dateTime(deadline, 'UTC') }} {{ t('projects.utc') }}</time
    >
    <span class="block">{{ remaining }}</span>
  </p>
  <div class="flex flex-wrap gap-2">
    <AppButton
      variant="secondary"
      :busy="pending?.restoring === project.id"
      :disabled="disabled || deadline.getTime() <= now"
      @click="change(project)"
      >{{ t('projects.restore') }}</AppButton
    >
    <AppButton variant="danger-text" :disabled="disabled" @click="confirm(project)">{{
      t('projects.erase')
    }}</AppButton>
  </div>
</template>
