<script setup lang="ts">
import { IconArrowRight, IconCheck } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import { AppButton } from '~/shared/ui'
import SetupLayout from '~/shared/ui/SetupLayout.vue'
import SetupSteps from '~/shared/ui/SetupSteps.vue'
import TrackingScript from './TrackingScript.vue'
import { useProject } from './queries'
import { rememberProject } from './selection'

const props = defineProps<{ id: string; first: boolean }>()
const emit = defineEmits<{ close: [] }>()
const { data: project, missing } = useProject(props.id)
const heading = useTemplateRef<HTMLElement>('heading')
const published = ref(false)
const add = useTemplateRef<HTMLElement>('add')
const visit = useTemplateRef<HTMLElement>('visit')
async function showVisit(next: boolean) {
  published.value = next
  await nextTick()
  const target = next ? visit.value : add.value
  target?.focus()
  target?.scrollIntoView({ block: 'center' })
}
watchEffect(() => {
  if (!project.value || missing.value || project.value.delete_at) emit('close')
})
onMounted(() => {
  rememberProject(props.id)
  heading.value?.focus()
})
</script>
<template>
  <SetupLayout
    v-if="project"
    :step="first ? 'installation' : undefined"
    :class="{ 'mx-auto w-full max-w-xl px-5 py-12': !first }"
  >
    <SetupSteps v-if="!first" step="installation" standalone />
    <p role="status" class="mb-3 flex items-center gap-2 font-medium text-(--accent-text)">
      <Transition appear name="confirmation">
        <IconCheck aria-hidden="true" :size="20" />
      </Transition>
      {{ t('projects.success') }}
    </p>
    <h1 ref="heading" tabindex="-1">{{ t('projects.installTitle') }}</h1>
    <p class="mt-2 wrap-anywhere text-(--muted)">{{ project.name }}</p>
    <section v-if="!published" class="mt-5 rounded-2xl border border-(--line) p-4">
      <h2 ref="add" tabindex="-1">{{ t('projects.addScript') }}</h2>
      <TrackingScript :project="project" />
      <AppButton class="mt-4 w-full" @click="showVisit(true)"
        >{{ t('projects.published') }}<IconArrowRight aria-hidden="true"
      /></AppButton>
    </section>
    <section
      class="mt-4 border-(--line) p-4"
      :class="published ? 'rounded-2xl border' : 'border-t'"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h2 ref="visit" tabindex="-1">{{ t('projects.visitSite') }}</h2>
        <AppButton v-if="published" variant="secondary" @click="showVisit(false)">{{
          t('projects.showScript')
        }}</AppButton>
      </div>
      <p v-if="published" class="mt-2">{{ t('projects.visitInstructions') }}</p>
    </section>
    <AppButton class="mt-3 w-full" variant="secondary" @click="emit('close')">{{
      t('projects.skip')
    }}</AppButton>
  </SetupLayout>
</template>
<style scoped>
.confirmation-enter-active {
  stroke-dasharray: 24;
  animation: check 200ms ease-out;
}
@keyframes check {
  from {
    stroke-dashoffset: 24;
  }
}
</style>
