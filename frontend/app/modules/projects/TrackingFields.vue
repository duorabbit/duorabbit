<script setup lang="ts">
import { IconX } from '@tabler/icons-vue'
import { domainHost } from './domains'
import { t } from '~/shared/i18n'
import { AppField } from '~/shared/ui'

const props = defineProps<{ savedZone: string; disabled: boolean }>()
const zone = defineModel<string>('zone', { required: true })
const restricted = defineModel<boolean>('restricted', { required: true })
const group = useId()
const filter = ref('')
const now = ref(new Date())
const timer = window.setInterval(() => {
  now.value = new Date()
}, 15000)
onBeforeUnmount(() => {
  window.clearInterval(timer)
})
function local(timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'longOffset',
    }).formatToParts(now.value)
    const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
    const offset = part('timeZoneName').slice(3) || '+00:00'
    return { time: `${part('hour')}:${part('minute')}`, offset }
  } catch {
    return undefined
  }
}
const clock = computed(() => local(zone.value))
const query = computed(() => filter.value.trim().toLowerCase().replaceAll('_', ' '))
const options = computed(() => {
  const zones = new Set([
    props.savedZone,
    'UTC',
    'Europe/Kyiv',
    ...Intl.supportedValuesOf('timeZone'),
  ])
  const offset = query.value.match(/^(?:utc\s*)?([+-])(\d{1,2})(?::?(\d{2}))?$/)
  const prefix = offset
    ? String(offset[1]) + String(offset[2]).padStart(2, '0') + ':' + (offset[3] ?? '')
    : ''
  return [...zones].filter(
    (z) =>
      z &&
      (z.toLowerCase().replaceAll('_', ' ').includes(query.value) ||
        (prefix && local(z)?.offset.startsWith(prefix))),
  )
})
const domains = defineModel<string[]>('domains', { required: true })
const entry = defineModel<string>('entry', { required: true })
const domainError = ref('')
const domainField = useTemplateRef<{ focus(): void }>('domainField')
watch(restricted, () => {
  domainError.value = ''
})
function remove(host: string) {
  domains.value = domains.value.filter((item) => item !== host)
  domainError.value = ''
  domainField.value?.focus()
}
function parse(text: string) {
  const hosts = new Set(domains.value)
  const invalid: string[] = []
  let error = ''
  for (const address of text.split(/[\s,]+/).filter(Boolean)) {
    const host = domainHost(address)
    if (!host) {
      invalid.push(address)
      error = t('projects.badHost')
    } else if (hosts.has(host)) {
      error ||= t('projects.duplicate')
    } else if (hosts.size === 20) {
      error = t('projects.tooManyDomains')
      invalid.push(address)
    } else hosts.add(host)
  }
  return { hosts: [...hosts], invalid, error, valid: hosts.size > 0 && invalid.length === 0 }
}
const draft = computed(() => parse(entry.value))
const validDomains = computed(() => !restricted.value || draft.value.valid)
function add(text: string) {
  const result = parse(text)
  domains.value = result.hosts
  entry.value = result.invalid.join(', ')
  domainError.value = result.error
  return result.valid
}
function keydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Enter' || event.key === ',') {
    event.preventDefault()
    add(entry.value)
  } else if (event.key === 'Backspace' && !entry.value) {
    const last = domains.value.at(-1)
    if (last) remove(last)
  }
}
function paste(event: ClipboardEvent) {
  const input = event.target as HTMLInputElement
  if (!event.clipboardData) return
  event.preventDefault()
  add(
    input.value.slice(0, input.selectionStart ?? 0) +
      event.clipboardData.getData('text/plain') +
      input.value.slice(input.selectionEnd ?? 0),
  )
}
function validate() {
  zoneError.value = ''
  if (!restricted.value || add(entry.value)) return true
  domainError.value ||= t('projects.requiredHost')
  domainField.value?.focus()
  return false
}
const zoneField = useTemplateRef<{ focus(): void }>('zoneField')
const zoneError = ref('')
function reject(code: 'invalid_time_zone' | 'invalid_domain' | 'too_many_domains') {
  if (code === 'invalid_time_zone') {
    zoneError.value = t('projects.invalidZone')
    zoneField.value?.focus()
  } else {
    domainError.value = t(
      code === 'invalid_domain' ? 'projects.badHost' : 'projects.tooManyDomains',
    )
    domainField.value?.focus()
  }
}
defineExpose({ validate, reject, validDomains })
</script>
<template>
  <section class="grid min-w-0 gap-4 border-t border-(--line) pt-5">
    <h2>{{ t('projects.tracking') }}</h2>
    <AppField
      v-model="filter"
      :disabled="disabled"
      :label="t('projects.findZone')"
      :placeholder="t('projects.zoneSearch')"
      @keydown.enter.prevent
    />
    <AppField
      ref="zoneField"
      v-model="zone"
      :error="zoneError"
      type="select"
      :disabled="disabled"
      :label="t('projects.zone')"
      :hint="t('projects.midnight')"
      @change="
        filter = '';
        zoneError = ''
      "
    >
      <option v-for="item in options" :key="item" :value="item">{{ item }}</option>
    </AppField>
    <p v-if="!options.length" role="status">{{ t('projects.noZone') }}</p>
    <p class="wrap-anywhere">
      {{ zone }} <span v-if="clock">{{ t('projects.localClock', clock) }}</span>
    </p>
    <fieldset class="grid min-w-0 gap-2" :disabled="disabled">
      <legend class="mb-2 font-semibold">{{ t('projects.allowed') }}</legend>
      <label
        ><input v-model="restricted" :name="group" type="radio" :value="false" />
        {{ t('projects.allowAll') }}</label
      >
      <label
        ><input v-model="restricted" :name="group" type="radio" :value="true" />
        {{ t('projects.restrict') }}</label
      >
      <template v-if="restricted">
        <div class="flex flex-wrap gap-2">
          <button
            v-for="host in domains"
            :key="host"
            type="button"
            class="min-h-9 max-w-full rounded-lg border border-(--line) bg-(--field) px-2 wrap-anywhere"
            :aria-label="t('projects.removeHost', { host })"
            @click="remove(host)"
          >
            <span>{{ host }}</span> <IconX class="inline" :size="16" aria-hidden="true" />
          </button>
        </div>
        <AppField
          ref="domainField"
          v-model="entry"
          :label="t('projects.addHosts')"
          :error="domainError || draft.error"
          :hint="t('projects.hostHint')"
          autocomplete="off"
          @input="domainError = ''"
          @keydown="keydown"
          @paste="paste"
        />
        <p class="text-sm text-(--muted)" aria-live="polite">
          {{ t('projects.hostCount', { count: domains.length }) }}
        </p>
      </template>
    </fieldset>
  </section>
</template>
