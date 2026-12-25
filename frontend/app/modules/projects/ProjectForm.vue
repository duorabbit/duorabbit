<script setup lang="ts">
import { useCreateProject, creationError } from './mutations'
import { t } from '~/shared/i18n'
import { isPersonalSettings } from '~/shared/routes'
import { AppButton, AppDialog } from '~/shared/ui'
import { useFormViewport } from '~/shared/ui/useFormViewport'
import SetupLayout from '~/shared/ui/SetupLayout.vue'
import SetupSteps from '~/shared/ui/SetupSteps.vue'
import type { GeneralControls, TrackingControls } from './project'
import GeneralFields from './GeneralFields.vue'
import TrackingFields from './TrackingFields.vue'

const props = defineProps<{ first: boolean; masked: boolean }>()
const emit = defineEmits<{ cancel: []; created: [string] }>()
const name = ref('')
const entry = ref('')
const domains = ref<string[]>([])
const restricted = ref(false)
const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
const zone = ref(deviceZone)
const general = useTemplateRef<GeneralControls>('general')
const tracking = useTemplateRef<TrackingControls>('tracking')
const busy = ref(false)
const uncertain = ref(false)
const message = ref('')
const alert = useTemplateRef<HTMLParagraphElement>('alert')
const controller = new AbortController()
const { create, check } = useCreateProject(controller.signal)
onBeforeUnmount(() => {
  controller.abort()
})
const router = useRouter()
const done = ref(false)
const dirty = computed(
  () => !done.value && !!(name.value || restricted.value || zone.value !== deviceZone),
)
const pending = shallowRef<(allow: boolean) => void>()
const form = useTemplateRef<HTMLFormElement>('form')
useFormViewport(form)
const invalidField = shallowRef<HTMLElement>()
function finish(allow = false) {
  const resolve = pending.value
  pending.value = undefined
  resolve?.(allow)
}
function leave() {
  if (done.value) return true
  if (busy.value || pending.value) return false
  if (!dirty.value) return true
  invalidField.value = undefined
  return new Promise<boolean>((resolve) => {
    pending.value = resolve
  })
}
defineExpose({ dirty, leave })
const removeGuard = router.beforeEach((to) => {
  if (to.path === '/projects/new' || (isPersonalSettings(to.name) && !busy.value)) return true
  return leave()
})
function beforeUnload(event: BeforeUnloadEvent) {
  if (dirty.value) event.preventDefault()
}
function shortcut(event: KeyboardEvent) {
  if (
    router.currentRoute.value.path !== '/projects/new' ||
    pending.value ||
    document.querySelector('[role="dialog"]') ||
    !(event.ctrlKey || event.metaKey) ||
    event.key.toLowerCase() !== 's'
  )
    return
  event.preventDefault()
  void submit()
}
const heading = useTemplateRef<HTMLHeadingElement>('heading')
onMounted(() => {
  if (props.first) heading.value?.focus()
  window.addEventListener('beforeunload', beforeUnload)
  window.addEventListener('keydown', shortcut)
})
onBeforeUnmount(() => {
  removeGuard()
  finish()
  window.removeEventListener('beforeunload', beforeUnload)
  window.removeEventListener('keydown', shortcut)
})
const failedCheck = ref(false)
async function view() {
  if (busy.value) return
  busy.value = true
  failedCheck.value = !(await check())
  busy.value = false
  if (failedCheck.value || controller.signal.aborted) return
  done.value = true
  await router.replace({ path: '/projects', force: true })
}
async function saveAndLeave() {
  const request = pending.value
  await submit()
  if (request !== pending.value) return
  await nextTick()
  invalidField.value =
    form.value?.querySelector<HTMLElement>('[aria-invalid=true]') ?? alert.value ?? undefined
  // Pass the focus target to the dialog before removing it.
  if (invalidField.value) await nextTick()
  finish(done.value && !props.masked)
}
async function submit() {
  if (done.value || busy.value || uncertain.value || props.masked) return
  message.value = ''
  const values = general.value?.validate()
  if (!values || !tracking.value?.validate()) return
  busy.value = true
  try {
    const project = await create({
      ...values,
      time_zone: zone.value,
      allowed_domains: restricted.value ? [...domains.value] : [],
    })
    if (controller.signal.aborted) return
    done.value = true
    if (!pending.value) emit('created', project.id)
  } catch (error) {
    if (controller.signal.aborted) return
    const problem = creationError(error)
    busy.value = false
    await nextTick()
    if (problem.code === 'invalid_name') await general.value?.reject('name')
    else if (problem.code) tracking.value.reject(problem.code)
    else {
      uncertain.value = !!problem.uncertain
      message.value = t(problem.message)
      await nextTick()
      alert.value?.focus()
    }
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <Transition :appear="!first" name="project">
    <SetupLayout :step="first ? 'project' : undefined" :class="{ 'workspace-form': !first }">
      <SetupSteps v-if="!first" standalone step="project" />
      <h1 ref="heading" tabindex="-1">{{ t(first ? 'projects.first' : 'projects.new') }}</h1>
      <p class="mt-2 text-(--muted)">{{ t('projects.intro') }}</p>
      <form
        ref="form"
        class="grid gap-(--field-gap)"
        :class="first ? 'mt-7' : 'mt-8'"
        @submit.prevent="submit"
      >
        <GeneralFields
          ref="general"
          v-model:name="name"
          creating
          :name-placeholder="first ? undefined : t('projects.nameExample')"
          :disabled="busy || uncertain"
        />
        <TrackingFields
          ref="tracking"
          v-model:entry="entry"
          v-model:domains="domains"
          v-model:zone="zone"
          v-model:restricted="restricted"
          :masked="masked"
          :saved-zone="deviceZone"
          :disabled="busy || uncertain"
        />
        <p v-if="message" ref="alert" tabindex="-1" role="alert">{{ message }}</p>
        <AppButton v-if="uncertain" :busy="busy" @click="view">{{
          t(failedCheck ? 'common.retry' : 'projects.view')
        }}</AppButton>
        <div v-else :class="first ? 'mt-2 grid gap-2' : 'actions'">
          <AppButton v-if="!first" :disabled="busy" variant="secondary" @click="emit('cancel')">{{
            t('projects.cancel')
          }}</AppButton>
          <AppButton type="submit" :busy="busy" :disabled="!tracking?.validDomains">{{
            t(busy ? 'projects.creating' : 'projects.submit')
          }}</AppButton>
          <AppButton v-if="first" :disabled="busy" variant="secondary" @click="emit('cancel')">{{
            t('projects.skip')
          }}</AppButton>
        </div>
      </form>
      <AppDialog
        v-if="!masked && pending"
        :model-value="true"
        :return-focus="invalidField"
        :title="t('projects.unsaved')"
        @update:model-value="!busy && finish()"
      >
        <h2>{{ t('projects.unsaved') }}</h2>
        <p class="my-4">{{ t(uncertain ? 'projects.uncertain' : 'projects.leave') }}</p>
        <div class="flex flex-wrap justify-end gap-1">
          <AppButton variant="secondary" :disabled="busy" @click="finish()">{{
            t('projects.cancel')
          }}</AppButton>
          <AppButton variant="secondary" :disabled="busy" @click="finish(true)">{{
            t('projects.discard')
          }}</AppButton>
          <AppButton
            v-if="!uncertain"
            :busy="busy"
            :disabled="!tracking?.validDomains"
            @click="saveAndLeave"
            >{{ t('projects.submit') }}</AppButton
          >
        </div>
      </AppDialog>
    </SetupLayout>
  </Transition>
</template>

<style scoped>
.project-enter-active {
  animation: project-appear 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.workspace-form {
  width: min(500px, 100% - 44px);
  margin-inline: auto;
  padding-block: var(--page-padding, 64px) 40px;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  margin-top: 4px;
  border-top: 1px solid var(--line);
  padding-top: 24px;
}
@media (max-width: 767px) {
  .workspace-form {
    width: calc(100% - 36px);
    padding-top: 32px;
  }
  .actions {
    flex-direction: column-reverse;
    reading-flow: flex-visual;
  }
}
</style>
