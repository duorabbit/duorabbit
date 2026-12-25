<script setup lang="ts">
import { IconX } from '@tabler/icons-vue'
import TimeZonePicker from './TimeZonePicker.vue'
import { domainHost } from './domains'
import { t } from '~/shared/i18n'
import { AppField, AppTooltip } from '~/shared/ui'

defineProps<{ savedZone: string; disabled: boolean; masked: boolean }>()
const zone = defineModel<string>('zone', { required: true })
const restricted = defineModel<boolean>('restricted', { required: true })
const group = useId()
const domains = defineModel<string[]>('domains', { required: true })
const entry = defineModel<string>('entry', { required: true })
const domainError = ref('')
const domainField = useTemplateRef<{ focus(): void }>('domainField')
watch(restricted, () => {
  domainError.value = ''
})
// Vue only waits for animations on the group item itself. The button inside it moves.
function enterHost(item: Element, done: () => void) {
  const animation = item
    .querySelector('button')
    ?.getAnimations()
    .find((a) => a instanceof CSSAnimation)
  if (animation) void animation.finished.then(done, done)
  else done()
}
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
  <div class="grid min-w-0 gap-4">
    <TimeZonePicker
      v-if="!masked"
      ref="zoneField"
      v-model="zone"
      :saved-zone="savedZone"
      :disabled="disabled"
      :error="zoneError"
      @update:model-value="zoneError = ''"
    />
    <fieldset class="grid min-w-0" :disabled="disabled">
      <legend class="mb-2 font-semibold">{{ t('projects.allowed') }}</legend>
      <label class="flex min-h-11 cursor-pointer items-center gap-2"
        ><input v-model="restricted" :name="group" type="radio" :value="false" />
        {{ t('projects.allowAll') }}</label
      >
      <label class="flex min-h-11 cursor-pointer items-center gap-2"
        ><input v-model="restricted" :name="group" type="radio" :value="true" />
        {{ t('projects.restrict') }}</label
      >
      <div class="hosts" :inert="!restricted" :aria-hidden="!restricted">
        <div class="grid min-h-0 gap-2 overflow-hidden px-1 -mx-1">
          <TransitionGroup
            tag="div"
            name="host"
            class="flex flex-wrap gap-2 pt-1"
            @enter="enterHost"
          >
            <span v-for="host in domains" :key="host" class="min-w-0">
              <AppTooltip side="top" :label="t('projects.removeHost', { host })">
                <button
                  type="button"
                  class="min-h-11 max-w-full rounded-lg border border-(--line) bg-(--field) px-2 wrap-anywhere"
                  :aria-label="t('projects.removeHost', { host })"
                  @click="remove(host)"
                >
                  <span>{{ host }}</span> <IconX class="inline" :size="16" aria-hidden="true" />
                </button>
              </AppTooltip>
            </span>
          </TransitionGroup>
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
        </div>
      </div>
    </fieldset>
  </div>
</template>
<style scoped>
input[type='radio'] {
  display: grid;
  place-items: center;
  width: 17px;
  height: 17px;
  flex: none;
  cursor: inherit;
  appearance: none;
  border: 1.5px solid var(--muted);
  border-radius: 50%;
}
input:checked {
  border-color: var(--accent);
}
input:checked::after {
  content: '';
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
}
@media (forced-colors: active) {
  input[type='radio'] {
    appearance: auto;
  }
}
.hosts {
  display: grid;
  grid-template-rows: 1fr;
  transition:
    grid-template-rows 260ms,
    opacity 200ms;
}
.hosts[inert] {
  grid-template-rows: 0fr;
  opacity: 0;
}
.host-enter-active button {
  animation: project-appear 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
</style>
