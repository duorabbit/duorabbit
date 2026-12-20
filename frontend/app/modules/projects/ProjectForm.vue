<script setup lang="ts">
import { IconClock } from '@tabler/icons-vue'
import { isProject, type Project } from './project'
import { api } from '~/shared/api'
import { t } from '~/shared/i18n'
import { AppButton, AppField } from '~/shared/ui'
import SetupSteps from '~/shared/ui/SetupSteps.vue'

defineProps<{ first: boolean; showSteps: boolean }>()
const emit = defineEmits<{ cancel: []; view: []; created: [Project]; unauthenticated: [] }>()
const name = ref('')
const domains = ref('')
const timeZone = ref(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC')
const zones = new Set([timeZone.value, 'UTC', ...Intl.supportedValuesOf('timeZone')])
const description = ref('')

const details = useTemplateRef<HTMLDetailsElement>('details')
const fields = {
  timeZone: useTemplateRef<{ focus(): void }>('zoneField'),
  name: useTemplateRef<{ focus(): void }>('nameField'),
  domains: useTemplateRef<{ focus(): void }>('domainsField'),
  description: useTemplateRef<{ focus(): void }>('descriptionField'),
}
type Field = keyof typeof fields
const error = ref<Partial<Record<Field, string>>>({})
async function invalid(field: Field, message: string) {
  if (field === 'description' && details.value) details.value.open = true
  error.value = { [field]: message }
  await nextTick()
  fields[field].value?.focus()
}

function validHost(host: string) {
  return (
    host.length <= 253 &&
    host.split('.').every((label) => /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(label))
  )
}

const busy = ref(false)
const uncertain = ref(false)
const message = ref('')
const alert = useTemplateRef<HTMLParagraphElement>('alert')
const controller = new AbortController()
onBeforeUnmount(() => {
  controller.abort()
})

async function showError(text: string) {
  message.value = text
  await nextTick()
  alert.value?.focus()
}

async function submit() {
  if (busy.value || uncertain.value) return
  message.value = ''
  error.value = {}
  const title = name.value.trim()
  if (!title || Array.from(title).length > 100 || /\p{Cc}/u.test(name.value))
    return invalid('name', t('projects.invalidName'))
  const notes = description.value.trim()
  if (Array.from(notes).length > 500 || /\p{Cc}/u.test(description.value.replace(/[\n\t]/g, '')))
    return invalid('description', t('projects.invalidDescription'))
  if (!zones.has(timeZone.value)) return invalid('timeZone', t('projects.invalidZone'))
  const hosts = domains.value.trim() ? domains.value.split(',').map((host) => host.trim()) : []
  if (!hosts.every(validHost)) return invalid('domains', t('projects.invalidDomain'))
  const allowed_domains = [...new Set(hosts.map((host) => host.toLowerCase()))]
  if (allowed_domains.length > 20) return invalid('domains', t('projects.tooManyDomains'))
  if (!navigator.onLine) return showError(t('errors.offline'))
  busy.value = true
  const { signal } = controller
  const result = await api
    .POST('/api/projects', {
      signal,
      body: { name: title, description: notes, time_zone: timeZone.value, allowed_domains },
    })
    .catch(() => undefined)
  busy.value = false
  if (signal.aborted) return
  if (result?.response.status === 401) {
    emit('unauthenticated')
    return
  }
  if (result?.response.status === 201 && isProject(result.data)) {
    emit('created', result.data)
    return
  }
  // A dropped response can hide a committed write. Only a fresh list is safe to request.
  if (!result || result.response.ok || result.response.status >= 500) {
    uncertain.value = true
    return showError(t('projects.uncertain'))
  }
  switch (result.error?.code) {
    case 'invalid_description':
      return invalid('description', t('projects.invalidDescription'))
    case 'invalid_name':
      return invalid('name', t('projects.invalidName'))
    case 'invalid_time_zone':
      return invalid('timeZone', t('projects.invalidZone'))
    case 'invalid_domain':
      return invalid('domains', t('projects.invalidDomain'))
    case 'too_many_domains':
      return invalid('domains', t('projects.tooManyDomains'))
    default:
      return showError(t('errors.server'))
  }
}
</script>
<template>
  <section>
    <SetupSteps v-if="showSteps" step="project" />
    <h1>{{ t(first ? 'projects.first' : 'projects.new') }}</h1>
    <p>{{ t('projects.intro') }}</p>
    <form novalidate @submit.prevent="submit">
      <AppField
        ref="nameField"
        v-model="name"
        :disabled="busy || uncertain"
        :error="error.name"
        required
        :label="t('projects.name')"
        :placeholder="t('projects.nameExample')"
      />
      <AppField
        ref="domainsField"
        v-model="domains"
        :disabled="busy || uncertain"
        :error="error.domains"
        :label="t('projects.domains')"
        :hint="t('projects.domainsHint')"
        :placeholder="t('projects.domainExample')"
      />
      <AppField
        ref="zoneField"
        v-model="timeZone"
        :disabled="busy || uncertain"
        :error="error.timeZone"
        type="select"
        required
        :label="t('projects.zone')"
      >
        <template #icon><IconClock /></template>
        <option v-for="zone in zones" :key="zone">{{ zone }}</option>
      </AppField>
      <details ref="details">
        <summary>{{ t('projects.addDescription') }}</summary>
        <AppField
          ref="descriptionField"
          v-model="description"
          :disabled="busy || uncertain"
          :error="error.description"
          type="textarea"
          :rows="3"
          :label="t('projects.description')"
        />
      </details>
      <p v-if="message" ref="alert" tabindex="-1" role="alert">{{ message }}</p>
      <template v-if="uncertain">
        <AppButton @click="emit('view')">{{ t('projects.view') }}</AppButton>
      </template>
      <template v-else>
        <AppButton type="submit" :busy="busy">{{ t('projects.submit') }}</AppButton>
        <AppButton :disabled="busy" variant="secondary" @click="emit('cancel')">{{
          t('projects.cancel')
        }}</AppButton>
      </template>
    </form>
  </section>
</template>
<style scoped>
section {
  width: min(90%, 420px);
  margin: auto;
  padding: 68px 0;
}
p {
  color: var(--muted);
  margin: 8px 0 24px;
}
form {
  display: grid;
  gap: 16px;
  grid-template-columns: minmax(0, 1fr);
}
[role='alert'] {
  color: var(--error);
  margin: 0;
}
summary {
  cursor: pointer;
  min-height: 44px;
  padding: 12px 0;
  color: var(--muted);
}
</style>
