<script setup lang="ts">
import { IconAlertTriangle, IconCopy } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import { AppButton } from '~/shared/ui'
import { needsScriptWarning, trackingTag } from './script'
import type { Project } from './project'

const props = defineProps<{ project: Pick<Project, 'id' | 'name'> }>()
const warn = needsScriptWarning()
const tag = computed(() => trackingTag(props.project.id))
const code = useTemplateRef<HTMLElement>('code')
const feedback = ref('')
let pending = false
let timer: number | undefined
async function copy() {
  if (pending) return
  pending = true
  clearTimeout(timer)
  feedback.value = ''
  try {
    await navigator.clipboard.writeText(tag.value)
    if (!code.value) return
    feedback.value = t('projects.copied')
    timer = window.setTimeout(() => (feedback.value = ''), 2000)
  } catch {
    if (!code.value) return
    feedback.value = t('projects.manualCopy')
    window.getSelection()?.selectAllChildren(code.value)
  } finally {
    pending = false
  }
}
onBeforeUnmount(() => {
  clearTimeout(timer)
})
</script>
<template>
  <div class="mt-3 grid gap-3">
    <p>{{ t('projects.installScript') }}</p>
    <div class="min-w-0 rounded-xl border border-(--line)">
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-(--line) p-3">
        <strong class="wrap-anywhere">{{
          t('projects.scriptLabel', { name: project.name })
        }}</strong>
        <div class="flex flex-wrap items-center gap-2">
          <span role="status">{{ feedback }}</span>
          <AppButton @click="copy"
            ><IconCopy aria-hidden="true" />{{ t('projects.copyScript') }}</AppButton
          >
        </div>
      </div>
      <pre
        class="p-3 text-sm whitespace-pre-wrap wrap-anywhere select-all"
      ><code ref="code">{{ tag }}</code></pre>
    </div>
    <p v-if="warn" class="flex items-start gap-2 text-sm">
      <IconAlertTriangle class="shrink-0" aria-hidden="true" />
      {{ t('projects.scriptWarning') }}
    </p>
    <p class="text-sm text-(--muted)">{{ t('projects.scriptVisits') }}</p>
  </div>
</template>
