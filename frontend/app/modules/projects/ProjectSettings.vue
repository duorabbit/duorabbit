<script setup lang="ts">
import RestoreProject from './RestoreProject.vue'
import { t } from '~/shared/i18n'
import { AppButton, AppField, AppDialog } from '~/shared/ui'
import { useTrash } from './trash'
import TrackingFields from './TrackingFields.vue'
import PictureEditor from './PictureEditor.vue'
import { rememberProject } from './selection'
import { useProject } from './queries'
import { sameSettings, useUpdateProject } from './update'
const props = defineProps<{ id: string; masked: boolean }>()
const { update, busy, message, rejected, unavailable, online, uncertain, verify } =
  useUpdateProject(props.id, () => props.masked)

const { missing, data: project, isFetching, isPaused, errorKey, refetch } = useProject(props.id)
const trash = useTrash()
async function askDelete() {
  if ((await leave()) && project.value && !project.value.delete_at && !props.masked)
    trash.confirm(project.value)
}
watchEffect(() => {
  if (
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
const nameField = useTemplateRef<{ focus(): void }>('nameField')
const descriptionField = useTemplateRef<{ focus(): void }>('descriptionField')
const nameError = ref('')
const descriptionError = ref('')
const base = shallowRef<typeof project.value>()
const zone = ref('')
const restricted = ref(false)
const domains = ref<string[]>([])
const entry = ref('')
const tracking = useTemplateRef<{
  validate(): boolean
  reject(code: 'invalid_time_zone' | 'invalid_domain' | 'too_many_domains'): void
}>('tracking')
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
  nameError.value = ''
  descriptionError.value = ''
}
watch(
  project,
  () => {
    if (!dirty.value) discard()
  },
  { immediate: true },
)
function trimSpace(value: string) {
  return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')
}
function shortcut(event: KeyboardEvent) {
  if (
    router.currentRoute.value.name !== 'projects' ||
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
  const title = trimSpace(name.value)
  const notes = description.value.replaceAll('\r\n', '\n')
  const text = trimSpace(notes)
  nameError.value =
    !title || Array.from(title).length > 100 || /\p{Cc}/u.test(name.value)
      ? t('projects.invalidName')
      : ''
  descriptionError.value =
    Array.from(text).length > 500 || /\p{Cc}/u.test(notes.replace(/[\n\t]/g, ''))
      ? t('projects.invalidDescription')
      : ''
  await nextTick()
  if (nameError.value) return nameField.value?.focus()
  if (descriptionError.value) return descriptionField.value?.focus()
  if (!tracking.value?.validate()) return
  const saved = await update(expected, {
    name: title,
    description: text,
    time_zone: zone.value === base.value?.time_zone ? expected.time_zone : zone.value,
    allowed_domains: domainsChanged.value
      ? restricted.value
        ? [...domains.value]
        : []
      : expected.allowed_domains,
  })
  if (rejected.value) {
    if (rejected.value === 'invalid_name') nameError.value = t('projects.invalidName')
    else if (rejected.value === 'invalid_description')
      descriptionError.value = t('projects.invalidDescription')
    else {
      tracking.value.reject(rejected.value)
      return
    }
    await nextTick()
    if (nameError.value) nameField.value?.focus()
    else descriptionField.value?.focus()
  }
  if (saved) {
    await nextTick()
    discard()
    return true
  }
}
const router = useRouter()
const form = useTemplateRef<HTMLFormElement>('form')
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
  if (to.name === 'settings-appearance' || (to.name === 'projects' && to.params.id === props.id))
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
    invalidField.value = form.value?.querySelector<HTMLElement>('[aria-invalid=true]') ?? undefined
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
  <section class="mx-auto w-[90%] max-w-3xl pt-12 pb-56">
    <h1>{{ t('projects.settings') }}</h1>
    <p v-if="(isFetching || isPaused) && !dirty && (online || !project)" role="status">
      {{ t('common.loading') }}
    </p>
    <template v-else-if="missing || unavailable">
      <h2 class="my-5">{{ t('projects.missing') }}</h2>
      <NuxtLink class="underline" to="/projects">{{ t('common.goToProjects') }}</NuxtLink>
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
      <section class="mt-8 rounded-xl border border-(--line) p-5">
        <h2>{{ project.name }}</h2>
        <code class="text-(--muted)">{{ project.id }}</code>
        <form ref="form" class="mt-6 grid gap-5" @submit.prevent="save()">
          <h2>{{ t('projects.general') }}</h2>
          <PictureEditor :project="project" :masked="masked" :online="online" />
          <AppField
            ref="nameField"
            v-model="name"
            :disabled="busy || !!uncertain"
            :label="t('projects.name')"
            :error="nameError"
          />
          <AppField
            ref="descriptionField"
            v-model="description"
            :disabled="busy || !!uncertain"
            type="textarea"
            rows="4"
            :label="t('projects.description')"
            :error="descriptionError"
          />
          <TrackingFields
            ref="tracking"
            :key="reset"
            v-model:entry="entry"
            v-model:domains="domains"
            v-model:zone="zone"
            v-model:restricted="restricted"
            :saved-zone="base?.time_zone ?? ''"
            :disabled="busy || !!uncertain"
          />
          <div v-if="dirty" class="save-bar">
            <p v-if="message" role="alert">{{ t(message) }}</p>
            <template v-if="uncertain">
              <p role="alert">{{ t('projects.unconfirmed') }}</p>
              <AppButton variant="secondary" :disabled="busy" @click="uncertain = undefined">{{
                t('projects.editDraft')
              }}</AppButton>
              <AppButton :busy="busy" :disabled="!online" @click="checkAgain">{{
                t('projects.checkAgain')
              }}</AppButton>
            </template>
            <template v-else-if="conflict">
              <p role="alert">{{ t('projects.conflict') }}</p>
              <AppButton variant="secondary" :disabled="busy" @click="discard">{{
                t('projects.reload')
              }}</AppButton>
              <AppButton :busy="busy" :disabled="!online" @click="save(true)">{{
                t('projects.overwrite')
              }}</AppButton>
            </template>
            <template v-else>
              <strong>{{ t('projects.unsaved') }}</strong>
              <AppButton variant="secondary" :disabled="busy" @click="discard">{{
                t('projects.discard')
              }}</AppButton>
              <AppButton type="submit" :busy="busy" :disabled="!online">{{
                t('projects.save')
              }}</AppButton>
            </template>
          </div>
        </form>
      </section>
      <section class="mt-5 rounded-xl border border-(--line) p-5">
        <h2>{{ t('projects.danger') }}</h2>
        <AppButton
          class="mt-3 text-(--error)"
          variant="ghost"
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
.save-bar {
  position: fixed;
  z-index: 4;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  width: max-content;
  max-width: min(94vw, 540px);
  padding: 10px 16px;
  gap: 8px;
  border-radius: 16px;
  border: 1px solid var(--line);
  background: var(--surface);
  box-shadow: 0 6px 32px #0002;
}
@media (max-width: 767px) {
  .save-bar {
    bottom: calc(72px + env(safe-area-inset-bottom));
  }
}
</style>
