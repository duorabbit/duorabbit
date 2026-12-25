<script setup lang="ts">
import { IconCheck, IconChevronDown, IconX } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import { AppDialog, AppField, AppTooltip } from '~/shared/ui'

const props = defineProps<{ savedZone: string; disabled: boolean; error: string }>()
const zone = defineModel<string>({ required: true })
const id = useId()
const trigger = useTemplateRef<HTMLButtonElement>('trigger')
defineExpose({ focus: () => trigger.value?.focus() })
const open = ref(false)
const filter = ref('')
const now = ref(new Date())
const timer = window.setInterval(() => {
  now.value = new Date()
}, 60000)
onBeforeUnmount(() => {
  window.clearInterval(timer)
})

function offset(timeZone: string) {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      timeZoneName: 'longOffset',
    }).formatToParts(now.value)
    const name = parts.find((part) => part.type === 'timeZoneName')?.value
    return name === 'GMT' ? '+00:00' : name?.slice(3)
  } catch {
    // The server can know zones that the browser does not.
    return undefined
  }
}
const current = computed(() => offset(zone.value))
const zones = computed(() =>
  [...new Set([props.savedZone, 'UTC', 'Europe/Kyiv', ...Intl.supportedValuesOf('timeZone')])]
    .filter(Boolean)
    .map((name) => ({ name, offset: offset(name) })),
)
function normalize(value: string) {
  return value.trim().toLowerCase().replaceAll('_', ' ')
}
const options = computed(() => {
  const query = normalize(filter.value)
  const match = query.match(/^(?:utc\s*)?([+-])(\d{1,2})(?::?(\d{2}))?$/)
  const prefix = match
    ? String(match[1]) + String(match[2]).padStart(2, '0') + ':' + (match[3] ?? '')
    : ''
  return zones.value.filter(
    (item) => normalize(item.name).includes(query) || (prefix && item.offset?.startsWith(prefix)),
  )
})
const active = ref(0)
const activeId = computed(() =>
  options.value[active.value] ? id + '-zone-' + String(active.value) : undefined,
)
watch([open, filter], () => {
  if (!open.value) {
    filter.value = ''
    return
  }
  active.value = filter.value
    ? 0
    : Math.max(
        0,
        options.value.findIndex((item) => item.name === zone.value),
      )
})
watchPostEffect(() => {
  if (open.value && activeId.value)
    document.getElementById(activeId.value)?.scrollIntoView({ block: 'nearest' })
})
function keydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Enter') {
    event.preventDefault()
    const item = options.value[active.value]
    if (item) select(item.name)
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const count = options.value.length
    if (count) active.value = (active.value + (event.key === 'ArrowDown' ? 1 : -1) + count) % count
  }
}
const changed = ref(false)
function select(name: string) {
  changed.value =
    name !== zone.value &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches &&
    document.documentElement.dataset.motion !== 'on'
  zone.value = name
  open.value = false
}
</script>
<template>
  <div class="min-w-0">
    <label :for="id" class="text-caption font-medium">{{ t('projects.zone') }}</label>
    <button
      :id="id"
      ref="trigger"
      type="button"
      :disabled="disabled"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-invalid="error ? true : undefined"
      :aria-describedby="id + '-value ' + id + '-message'"
      class="mt-2 flex min-h-11 w-full items-center justify-between gap-2 inset-field px-3 py-2 text-left aria-invalid:border-(--error)"
      @click="open = true"
    >
      <span
        :id="id + '-value'"
        :key="zone"
        class="wrap-anywhere"
        :class="{ reveal: changed }"
        @animationend="changed = false"
        @animationcancel="changed = false"
        >{{ zone }}
        <span v-if="current" class="inline-block text-sm text-(--muted)">{{
          t('projects.zoneOffset', { offset: current })
        }}</span>
      </span>
      <IconChevronDown class="shrink-0" :size="18" aria-hidden="true" />
    </button>
    <div :id="id + '-message'" class="mt-1 text-xs text-(--muted)">
      {{ t('projects.midnight') }}
      <div v-if="error" role="alert" class="text-(--error)">{{ error }}</div>
    </div>
    <AppDialog v-model="open" :title="t('projects.zone')" :return-focus="trigger ?? undefined">
      <AppField
        v-model="filter"
        :label="t('projects.findZone')"
        :placeholder="t('projects.zoneSearch')"
        autocomplete="off"
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        :aria-controls="id + '-list'"
        :aria-activedescendant="activeId"
        @keydown="keydown"
      >
        <template #action>
          <AppTooltip side="top" :label="t('settings.close')">
            <button
              type="button"
              class="grid size-11 place-items-center"
              :aria-label="t('settings.close')"
              @click="open = false"
            >
              <IconX :size="18" aria-hidden="true" />
            </button>
          </AppTooltip>
        </template>
      </AppField>
      <ul
        :id="id + '-list'"
        role="listbox"
        :aria-label="t('projects.zone')"
        aria-required="true"
        class="mt-2 max-h-[min(48dvh,calc(var(--visible-height,100dvh)-8rem))] scroll-py-1 overflow-y-auto overscroll-contain py-1"
      >
        <li
          v-for="(item, index) in options"
          :id="id + '-zone-' + String(index)"
          :key="item.name"
          :class="{ 'bg-(--field) outline-1 -outline-offset-1 outline-(--line)': index === active }"
          role="option"
          :aria-selected="item.name === zone"
          class="flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-lg p-2 wrap-anywhere hover:bg-(--field)"
          @click="select(item.name)"
        >
          <span
            >{{ item.name }}
            <span v-if="item.offset" class="inline-block text-sm text-(--muted)">{{
              t('projects.zoneOffset', { offset: item.offset })
            }}</span></span
          >
          <IconCheck v-if="zone === item.name" class="shrink-0" :size="18" aria-hidden="true" />
        </li>
      </ul>
      <p v-if="!options.length" role="status">{{ t('projects.noZone') }}</p>
    </AppDialog>
  </div>
</template>

<style scoped>
.reveal {
  animation: reveal 180ms linear;
}
@keyframes reveal {
  from {
    opacity: 0.2;
  }
}
</style>
