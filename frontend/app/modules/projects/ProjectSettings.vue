<script setup lang="ts">
import ProjectInstallation from './ProjectInstallation.vue'
import RestoreProject from './RestoreProject.vue'
import { t, preciseTime, timeAgo } from '~/shared/i18n'
import { isPersonalSettings } from '~/shared/routes'
import type { GeneralControls, TrackingControls } from './project'
import GeneralFields from './GeneralFields.vue'
import { AppButton, AppDialog } from '~/shared/ui'
import { useTrash } from './trash'
import { useTrackingHistory } from './history'
import TrackingScript from './TrackingScript.vue'
import TrackingFields from './TrackingFields.vue'
import PictureEditor from './PictureEditor.vue'
import { rememberProject } from './selection'
import { useProject } from './queries'
import { sameSettings, useUpdateProject } from './update'
const props = defineProps<{ id: string; masked: boolean; hasDomains: boolean }>()
const { update, busy, message, rejected, unavailable, online, uncertain, verify } =
  useUpdateProject(props.id, () => props.masked)

const { missing, data: project, isFetching, isPaused, errorKey, refetch } = useProject(props.id)
// A newly opened editor waits for stale data to refresh. Later reads keep the form mounted.
const opened = ref(false)
watchEffect(() => {
  if (project.value && !errorKey.value && ((!isFetching.value && !isPaused.value) || !online.value))
    opened.value = true
})
const router = useRouter()
const verifying = ref(false)
async function closeVerification() {
  verifying.value = false
  await nextTick()
  scriptHeading.value?.focus()
}
const scriptHeading = useTemplateRef<HTMLElement>('scriptHeading')
const {
  history,
  age,
  timeZone,
  error: historyError,
  refetch: retryHistory,
} = useTrackingHistory(props.id, () =>
  project.value &&
  !project.value.delete_at &&
  !props.masked &&
  !verifying.value &&
  !unavailable.value &&
  !errorKey.value &&
  opened.value &&
  !isPersonalSettings(router.currentRoute.value.name)
    ? project.value.time_zone
    : undefined,
)
const trash = useTrash()
async function askDelete() {
  if ((await leave()) && project.value && !project.value.delete_at && !props.masked)
    trash.confirm(project.value)
}
watchEffect(() => {
  if (
    !props.masked &&
    router.currentRoute.value.params.id === props.id &&
    project.value &&
    !project.value.delete_at &&
    !errorKey.value &&
    !isFetching.value &&
    !isPaused.value
  )
    rememberProject(project.value.id)
})

const name = ref('')
const description = ref('')
const general = useTemplateRef<GeneralControls>('general')
const base = shallowRef<typeof project.value>()
const zone = ref('')
const restricted = ref(false)
const domains = ref<string[]>([])
const entry = ref('')
const tracking = useTemplateRef<TrackingControls>('tracking')
const reset = ref(0)
const domainsChanged = computed(
  () =>
    restricted.value !== !!base.value?.allowed_domains.length ||
    (restricted.value &&
      (!!entry.value || domains.value.join(',') !== base.value?.allowed_domains.join(','))),
)
const dirty = computed(
  () =>
    !!base.value &&
    (domainsChanged.value ||
      zone.value !== base.value.time_zone ||
      name.value !== base.value.name ||
      description.value !== base.value.description),
)
const conflict = computed(
  () => dirty.value && base.value && project.value && !sameSettings(base.value, project.value),
)
function discard() {
  uncertain.value = undefined
  message.value = ''
  base.value = project.value
  reset.value++
  entry.value = ''
  zone.value = base.value?.time_zone ?? ''
  domains.value = [...(base.value?.allowed_domains ?? [])]
  restricted.value = !!domains.value.length
  name.value = base.value?.name ?? ''
  description.value = base.value?.description ?? ''
}
watch(
  project,
  () => {
    if (!dirty.value) discard()
  },
  { immediate: true },
)
function shortcut(event: KeyboardEvent) {
  if (
    router.currentRoute.value.name !== 'projects' ||
    verifying.value ||
    pending.value ||
    document.querySelector('[role="dialog"]') ||
    props.masked ||
    !dirty.value ||
    !(event.ctrlKey || event.metaKey) ||
    event.key.toLowerCase() !== 's'
  )
    return
  event.preventDefault()
  void save()
}
onMounted(() => {
  window.addEventListener('keydown', shortcut)
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', shortcut)
})
async function checkAgain() {
  if (await verify()) {
    await nextTick()
    discard()
  }
}
async function save(overwrite = false) {
  if (
    !dirty.value ||
    busy.value ||
    !online.value ||
    uncertain.value ||
    props.masked ||
    unavailable.value ||
    missing.value ||
    project.value?.delete_at ||
    (!overwrite && conflict.value)
  )
    return
  const expected = overwrite ? project.value : base.value
  if (!expected) return
  const values = general.value?.validate()
  if (!values) return
  if (!tracking.value?.validate()) return
  const saved = await update(expected, {
    ...values,
    time_zone: zone.value === base.value?.time_zone ? expected.time_zone : zone.value,
    allowed_domains: domainsChanged.value
      ? restricted.value
        ? [...domains.value]
        : []
      : expected.allowed_domains,
  })
  if (rejected.value) {
    if (rejected.value === 'invalid_name') await general.value?.reject('name')
    else if (rejected.value === 'invalid_description') await general.value?.reject('description')
    else tracking.value.reject(rejected.value)
  }
  if (saved) {
    await nextTick()
    discard()
    return true
  }
}
const form = useTemplateRef<HTMLFormElement>('form')
const saveBar = useTemplateRef<HTMLElement>('saveBar')
watchPostEffect((onCleanup) => {
  const bar = saveBar.value
  if (!bar) return
  const viewport = window.visualViewport
  function positionBar() {
    if (!bar || !viewport) return
    const covered = window.innerHeight - viewport.height - viewport.offsetTop
    bar.style.setProperty('--covered', String(Math.max(0, covered)) + 'px')
    bar.style.setProperty('--visible-height', String(viewport.height) + 'px')
  }
  function revealField() {
    positionBar()
    const field = document.activeElement
    if (!bar || !field || !form.value?.contains(field) || !field.matches('input, textarea')) return
    const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight
    const limit = Math.min(bottom, bar.getBoundingClientRect().top)
    const overlap = field.getBoundingClientRect().bottom + 8 - limit
    if (overlap > 0) window.scrollBy({ top: overlap, behavior: 'instant' })
  }
  revealField()
  viewport?.addEventListener('resize', revealField)
  viewport?.addEventListener('scroll', positionBar)
  onCleanup(() => {
    viewport?.removeEventListener('resize', revealField)
    viewport?.removeEventListener('scroll', positionBar)
  })
})
const invalidField = shallowRef<HTMLElement>()
const pending = shallowRef<(allow: boolean) => void>()
function finish(allow = false) {
  const resolve = pending.value
  pending.value = undefined
  resolve?.(allow)
}
function leave() {
  if (!dirty.value) return true
  if (busy.value || pending.value) return false
  invalidField.value = undefined
  return new Promise<boolean>((resolve) => {
    pending.value = resolve
  })
}
defineExpose({ leave, dirty })
const removeGuard = router.beforeEach((to) => {
  if (isPersonalSettings(to.name) || (to.name === 'projects' && to.params.id === props.id))
    return true
  return leave()
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (!dirty.value) return
  event.preventDefault()
}
onMounted(() => {
  window.addEventListener('beforeunload', beforeUnload)
})
onBeforeUnmount(() => {
  removeGuard()
  finish()
  window.removeEventListener('beforeunload', beforeUnload)
})
function abandon() {
  discard()
  finish(true)
}
async function saveAndLeave() {
  const request = pending.value
  const ok = await save()
  if (!ok && !props.masked) {
    verifying.value = false
    await nextTick()
    invalidField.value =
      form.value?.querySelector<HTMLElement>('[aria-invalid=true]') ??
      form.value?.querySelector<HTMLElement>('.save-bar [role=alert]') ??
      undefined
    await nextTick()
  }
  if (request === pending.value) finish(!!ok && !props.masked)
}
let away = false
onDeactivated(() => {
  away = true
})
onActivated(() => {
  if (away && dirty.value) void refetch()
  away = false
})
</script>
<template>
  <ProjectInstallation
    v-if="verifying"
    :id="id"
    :first="false"
    repeat
    :masked="masked"
    @close="closeVerification"
  />
  <section v-show="!verifying" class="mx-auto w-[90%] max-w-3xl pt-12 pb-56">
    <h1>{{ t('projects.settings') }}</h1>
    <div v-if="(isFetching || isPaused) && (!project || !opened)" role="status">
      <span class="sr-only">{{ t('common.loading') }}</span>
      <div aria-hidden="true" class="skeleton mt-8 grid gap-5 settings-group">
        <div class="h-14 w-1/2" />
        <div class="size-20" />
        <div class="h-20" />
        <div class="h-36" />
        <div class="h-8 w-1/3" />
        <div class="h-32" />
        <div v-if="hasDomains" class="h-52" />
        <div class="h-24" />
      </div>
      <div aria-hidden="true" class="skeleton mt-5 grid gap-3 settings-group">
        <div class="h-8 w-1/2" />
        <div class="h-8 sm:h-12" />
        <div class="h-36 sm:h-12" />
        <div class="h-72 sm:h-52" />
        <div class="h-28 sm:h-12" />
        <div class="h-14 sm:h-6" />
        <div class="h-12 w-44" />
      </div>
      <div aria-hidden="true" class="settings-group mt-5 h-32" />
    </div>
    <template v-else-if="missing || unavailable">
      <h2 class="my-5">{{ t('projects.missing') }}</h2>
      <NuxtLink class="inline-flex min-h-11 items-center underline" to="/projects">{{
        t('common.goToProjects')
      }}</NuxtLink>
    </template>
    <template v-else-if="errorKey">
      <p role="alert">{{ t(errorKey) }}</p>
      <AppButton @click="refetch()">{{ t('common.retry') }}</AppButton>
    </template>
    <template v-else-if="project?.delete_at">
      <h2 class="mt-6">{{ t('projects.trashed') }}</h2>
      <p>{{ project.name }} <code>{{ project.id }}</code></p>
      <RestoreProject :project="project" />
    </template>
    <template v-else-if="project">
      <div
        v-if="history?.has_pageviews === false"
        class="mt-5 flex flex-wrap items-center justify-between gap-2 max-md:rounded-xl max-md:border max-md:border-(--line) max-md:p-4"
      >
        <strong>{{ t('projects.startCollecting') }}</strong>
        <AppButton @click="scriptHeading?.focus()">{{ t('projects.installTracking') }}</AppButton>
      </div>
      <section class="mt-8 settings-group">
        <h2>{{ project.name }}</h2>
        <code class="text-(--muted)">{{ project.id }}</code>
        <form ref="form" class="mt-6 grid gap-(--field-gap)" @submit.prevent="save()">
          <h2>{{ t('projects.general') }}</h2>
          <PictureEditor :project="project" :masked="masked" :online="online" />
          <GeneralFields
            ref="general"
            :key="'general' + reset"
            v-model:name="name"
            v-model:description="description"
            :disabled="busy || !!uncertain"
          />
          <section class="grid min-w-0 gap-4 border-t border-(--line) pt-5">
            <h2>{{ t('projects.tracking') }}</h2>
            <TrackingFields
              ref="tracking"
              :key="reset"
              v-model:entry="entry"
              v-model:domains="domains"
              v-model:zone="zone"
              v-model:restricted="restricted"
              :masked="masked"
              :saved-zone="base?.time_zone ?? ''"
              :disabled="busy || !!uncertain"
            />
          </section>
          <div v-if="dirty" ref="saveBar" class="save-bar">
            <p v-if="message" tabindex="-1" role="alert">{{ t(message) }}</p>
            <template v-if="uncertain">
              <p tabindex="-1" role="alert">{{ t('projects.unconfirmed') }}</p>
              <AppButton variant="secondary" :disabled="busy" @click="uncertain = undefined">{{
                t('projects.editDraft')
              }}</AppButton>
              <AppButton :busy="busy" :disabled="!online" @click="checkAgain">{{
                t('projects.checkAgain')
              }}</AppButton>
            </template>
            <template v-else-if="conflict">
              <p tabindex="-1" role="alert">{{ t('projects.conflict') }}</p>
              <AppButton variant="secondary" :disabled="busy" @click="discard">{{
                t('projects.reload')
              }}</AppButton>
              <AppButton :busy="busy" :disabled="!online" @click="save(true)">{{
                t('projects.overwrite')
              }}</AppButton>
            </template>
            <template v-else>
              <strong>{{ t('projects.unsaved') }}</strong>
              <AppButton variant="ghost" :disabled="busy" @click="discard">{{
                t('projects.discard')
              }}</AppButton>
              <AppButton type="submit" :busy="busy" :disabled="!online">{{
                t('projects.save')
              }}</AppButton>
            </template>
          </div>
        </form>
      </section>
      <section v-if="!verifying" aria-labelledby="tracking-script" class="mt-5 settings-group">
        <h2 id="tracking-script" ref="scriptHeading" tabindex="-1">{{ t('projects.script') }}</h2>
        <div class="mt-3 text-sm">
          <p v-if="history?.last_pageview" class="wrap-anywhere">
            {{ t('projects.lastView', { age: timeAgo(age) }) }}
            <strong class="block">{{ history.last_pageview.host }}</strong>
            <time :datetime="history.last_pageview.time"
              >{{ preciseTime(history.last_pageview.time, timeZone) }} {{ timeZone }}</time
            >
          </p>
          <p v-else-if="history">
            {{ history.has_pageviews ? t('projects.viewsExpired') : t('projects.noPageviews') }}
          </p>
          <div v-else-if="historyError" class="flex flex-wrap items-center gap-2">
            <p role="alert">{{ t('projects.historyError') }}</p>
            <AppButton variant="secondary" @click="retryHistory()">{{
              t('common.retry')
            }}</AppButton>
          </div>
          <p v-else>{{ t('common.loading') }}</p>
        </div>
        <TrackingScript :key="project.id" :project="project" />
        <AppButton class="mt-4" :disabled="busy" @click="verifying = true">{{
          t('projects.verifyInstallation')
        }}</AppButton>
      </section>
      <section class="mt-5 settings-group">
        <h2>{{ t('projects.danger') }}</h2>
        <AppButton
          class="mt-3"
          variant="secondary"
          :disabled="busy || trash.disabled.value"
          @click="askDelete"
          >{{ t('projects.delete') }}</AppButton
        >
      </section>
    </template>
    <AppDialog
      v-if="!masked && pending"
      :model-value="true"
      :return-focus="invalidField"
      :title="t('projects.unsaved')"
      @update:model-value="finish()"
    >
      <h2>{{ t('projects.unsaved') }}</h2>
      <p class="my-4">{{ t('projects.leave') }}</p>
      <div class="flex flex-wrap justify-end gap-1">
        <AppButton variant="secondary" @click="finish()">{{ t('projects.cancel') }}</AppButton>
        <AppButton variant="secondary" :disabled="busy" @click="abandon">{{
          t('projects.discard')
        }}</AppButton>
        <AppButton
          :busy="busy"
          :disabled="
            !online || !!uncertain || !!conflict || missing || unavailable || !!project?.delete_at
          "
          @click="saveAndLeave"
          >{{ t('projects.save') }}</AppButton
        >
      </div>
    </AppDialog>
  </section>
</template>
<style scoped>
.settings-group {
  border-top: 1px solid var(--line);
  padding-top: 20px;
}
.skeleton > div {
  border-radius: 8px;
  background: var(--line);
}
.save-bar {
  position: fixed;
  z-index: 4;
  bottom: max(24px, var(--covered, 0px) + 8px);
  max-height: calc(var(--visible-height, 100dvh) - 32px);
  overflow-y: auto;
  left: calc(50% + var(--workspace-offset) / 2);
  transform: translateX(-50%);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  width: max-content;
  max-width: min(94vw - var(--workspace-offset), 540px);
  padding: 12px 16px;
  gap: 8px;
  border-radius: var(--radius-xl);
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: var(--overlay-shadow);
}
@media (max-width: 767px) {
  .settings-group {
    border: 1px solid var(--line);
    border-radius: var(--radius-xl);
    padding: 20px;
  }
  .save-bar {
    bottom: max(72px + env(safe-area-inset-bottom), var(--covered, 0px) + 8px);
  }
}
</style>
