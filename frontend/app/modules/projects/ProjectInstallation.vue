<script setup lang="ts">
import { IconArrowRight, IconCheck } from '@tabler/icons-vue'
import { isPersonalSettings } from '~/shared/routes'
import { displayZone } from './history'
import { useHeartbeat } from './heartbeat'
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
const active = () =>
  !props.masked &&
  !isPersonalSettings(router.currentRoute.value.name) &&
  !!project.value &&
  !missing.value &&
  !project.value.delete_at
const { since, received, view, failed, newest, delayed, retry, paused } = useVerification(
  props.id,
  active,
)

const zone = computed(() => displayZone(project.value?.time_zone ?? 'UTC'))
const heading = useTemplateRef<HTMLElement>('heading')
const published = ref(props.repeat)
const add = useTemplateRef<HTMLElement>('add')
const visit = useTemplateRef<HTMLElement>('visit')
const result = useTemplateRef<HTMLElement>('result')
const { confirmed, visible } = useHeartbeat(newest, active, published)
watch([received, published, confirmed], async () => {
  const focused = document.activeElement
  if (!received.value || !focused || !heading.value?.parentElement?.contains(focused)) return
  await nextTick()
  if (!focused.isConnected || focused.closest('[inert]')) {
    result.value?.focus({ preventScroll: !confirmed.value })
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
    :installed="confirmed"
    :step="first ? 'installation' : undefined"
    :class="{ 'mx-auto w-full max-w-xl px-5 py-12': !first }"
  >
    <SetupSteps v-if="!first && !repeat" step="installation" :installed="confirmed" standalone />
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
    <section
      v-if="!published"
      :inert="received"
      :class="{ leaving: received, paused: !visible }"
      class="mt-5 rounded-2xl border border-(--line) p-4"
    >
      <h2 ref="add" tabindex="-1">{{ t('projects.addScript') }}</h2>
      <TrackingScript :project="project" />
      <AppButton class="mt-4 w-full" @click="showVisit(true)"
        >{{ t('projects.published') }}<IconArrowRight aria-hidden="true"
      /></AppButton>
    </section>
    <section
      class="mt-4 border-(--line)"
      :class="published ? 'rounded-2xl border p-4' : 'border-t pt-4'"
    >
      <div :class="{ 'flex items-center gap-3': !published }">
        <div
          ref="graph"
          aria-hidden="true"
          class="graph"
          :class="published ? 'h-[114px]' : 'h-[46px] w-[28%] shrink-0'"
        >
          <canvas ref="trace" />
        </div>
        <div
          :class="{
            'text-center mt-4': published && received,
            'opacity-0': published && received && !confirmed,
            receipt: confirmed,
            paused: !visible,
          }"
        >
          <div
            v-if="!published || !received"
            class="flex flex-wrap items-center justify-between gap-2"
            :class="{ 'mt-4': published }"
          >
            <h2 ref="visit" tabindex="-1">{{ t('projects.visitSite') }}</h2>
            <AppButton v-if="published" variant="secondary" @click="showVisit(false)">{{
              t('projects.showScript')
            }}</AppButton>
          </div>
          <p
            ref="result"
            tabindex="-1"
            role="status"
            class="flex items-center gap-2 font-medium text-(--accent-text)"
            :class="{ 'justify-center': published }"
          >
            <IconCheck
              v-if="confirmed"
              aria-hidden="true"
              class="rounded-full border p-0.5"
              :size="23"
            />
            {{ confirmed ? t('projects.received') : '' }}
          </p>
          <p v-if="confirmed && view" class="mt-3 wrap-anywhere">
            <strong class="block">{{ view.host }}</strong>
            <time :datetime="view.time">{{ preciseTime(view.time, zone) }} {{ zone }}</time>
          </p>
          <template v-if="!failed">
            <p v-if="!since">{{ t('projects.preparing') }}</p>
            <p v-else-if="!received">{{ t('projects.waiting') }}</p>
          </template>
        </div>
      </div>
      <TrackingDiagnostics v-if="delayed && !failed" />
      <div v-if="failed" class="flex flex-wrap items-center gap-2">
        <p role="alert">
          {{ paused ? t('projects.verificationPaused') : t('projects.verificationError') }}
        </p>
        <AppButton variant="secondary" :disabled="paused" @click="retry">{{
          t('common.retry')
        }}</AppButton>
      </div>
      <p v-if="since && !failed && !received" class="mt-2">
        <span v-if="published">{{ t('projects.visitInstructions') }} </span>
        {{ t('projects.reloadSite') }}
      </p>
    </section>
    <AppButton
      v-if="!published || !received || confirmed"
      class="mt-3 w-full"
      :variant="confirmed ? 'primary' : 'secondary'"
      @click="emit('close')"
      >{{
        repeat
          ? t('projects.backSettings')
          : confirmed
            ? t('projects.continueProject')
            : t('projects.skip')
      }}</AppButton
    >
  </SetupLayout>
</template>
<style scoped>
.leaving {
  animation: fade 195ms 805ms forwards;
}
.receipt {
  animation: fade 320ms ease reverse;
}
.paused {
  animation-play-state: paused;
}
@keyframes fade {
  to {
    opacity: 0;
  }
}
.graph {
  overflow: hidden;
  color: var(--accent);
  border-radius: 14px;
  background: radial-gradient(
    ellipse at center,
    color-mix(in srgb, currentColor 6%, transparent),
    transparent 74%
  );
  position: relative;
}

.graph:before {
  content: '';
  position: absolute;
  inset: 0;
  background: radial-gradient(currentColor 0.8px, transparent 1px) center / 14px 14px;
  opacity: 0.16;
  mask-image: radial-gradient(ellipse, #000 20%, transparent 78%);
}

.graph canvas {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  mask-image: linear-gradient(90deg, transparent, #000 12%, #000 90%, transparent);
}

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
