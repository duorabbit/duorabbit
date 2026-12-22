<script setup lang="ts">
import { IconArrowRight, IconCheck } from '@tabler/icons-vue'
import { isPersonalSettings } from '~/shared/routes'
import { displayZone } from './history'
import { useVerification } from './verification'
import { t, preciseTime } from '~/shared/i18n'
import { AppButton } from '~/shared/ui'
import SetupLayout from '~/shared/ui/SetupLayout.vue'
import SetupSteps from '~/shared/ui/SetupSteps.vue'
import TrackingDiagnostics from './TrackingDiagnostics.vue'
import TrackingScript from './TrackingScript.vue'
import { useProject } from './queries'
import { rememberProject } from './selection'

const props = defineProps<{ id: string; first: boolean; masked: boolean; repeat?: boolean }>()
const emit = defineEmits<{ close: [] }>()
const { data: project, missing } = useProject(props.id)
const router = useRouter()
const { since, received, view, failed, delayed, retry, paused } = useVerification(
  props.id,
  () =>
    !props.masked &&
    !isPersonalSettings(router.currentRoute.value.name) &&
    !!project.value &&
    !missing.value &&
    !project.value.delete_at,
)
const zone = computed(() => displayZone(project.value?.time_zone ?? 'UTC'))
const heading = useTemplateRef<HTMLElement>('heading')
const published = ref(props.repeat)
const add = useTemplateRef<HTMLElement>('add')
const visit = useTemplateRef<HTMLElement>('visit')
const scriptStep = useTemplateRef<HTMLElement>('scriptStep')
const result = useTemplateRef<HTMLElement>('result')
watch(received, async () => {
  const moveFocus = scriptStep.value?.contains(document.activeElement)
  published.value = true
  if (moveFocus) {
    await nextTick()
    result.value?.focus()
  }
})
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
    <SetupSteps v-if="!first && !repeat" step="installation" standalone />
    <p
      v-if="!repeat"
      role="status"
      class="mb-3 flex items-center gap-2 font-medium text-(--accent-text)"
    >
      <Transition appear name="confirmation">
        <IconCheck aria-hidden="true" :size="20" />
      </Transition>
      {{ t('projects.success') }}
    </p>
    <h1 ref="heading" tabindex="-1">{{ t('projects.installTitle') }}</h1>
    <p class="mt-2 wrap-anywhere text-(--muted)">{{ project.name }}</p>
    <section v-if="!published" ref="scriptStep" class="mt-5 rounded-2xl border border-(--line) p-4">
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
      <p ref="result" tabindex="-1" role="status" class="mt-2 font-medium text-(--accent-text)">
        {{ received ? t('projects.received') : '' }}
      </p>
      <p v-if="view" class="wrap-anywhere">
        <strong class="block">{{ view.host }}</strong>
        <time :datetime="view.time">{{ preciseTime(view.time, zone) }} {{ zone }}</time>
      </p>
      <TrackingDiagnostics v-if="delayed && !failed" />
      <div v-if="failed" class="flex flex-wrap items-center gap-2">
        <p role="alert">
          {{ paused ? t('projects.verificationPaused') : t('projects.verificationError') }}
        </p>
        <AppButton variant="secondary" :disabled="paused" @click="retry">{{
          t('common.retry')
        }}</AppButton>
      </div>
      <p v-else-if="!since">{{ t('projects.preparing') }}</p>
      <p v-else-if="!received">{{ t('projects.waiting') }}</p>
      <p v-if="since && !failed && !received" class="mt-2">
        <span v-if="published">{{ t('projects.visitInstructions') }} </span>
        {{ t('projects.reloadSite') }}
      </p>
    </section>
    <AppButton class="mt-3 w-full" variant="secondary" @click="emit('close')">{{
      repeat
        ? t('projects.backSettings')
        : received
          ? t('projects.continueProject')
          : t('projects.skip')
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
