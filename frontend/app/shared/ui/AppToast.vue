<script setup lang="ts">
import {
  IconCircleCheck,
  IconAlertTriangle,
  IconInfoCircle,
  IconAlertCircle,
  IconX,
} from '@tabler/icons-vue'
import AppTooltip from './AppTooltip.vue'
import { t } from '~/shared/i18n'

const icons = {
  success: IconCircleCheck,
  error: IconAlertCircle,
  warning: IconAlertTriangle,
  info: IconInfoCircle,
}
const props = defineProps<{ variant: keyof typeof icons; message: string; persistent?: boolean }>()
const emit = defineEmits<{ close: [] }>()
// Mount the live region before adding its text so screen readers announce the change.
const ready = ref(false)
onMounted(() => {
  ready.value = true
})
const hovered = ref(false)
const focused = ref(false)
watchEffect((cleanup) => {
  if (props.persistent || hovered.value || focused.value) return
  const timer = window.setTimeout(() => {
    emit('close')
  }, 8000)
  cleanup(() => {
    window.clearTimeout(timer)
  })
})
</script>
<template>
  <div
    class="fixed top-16 left-1/2 z-10 flex w-max max-w-[94vw] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-(--line) bg-(--surface) p-3 shadow-lg"
    @mouseenter="hovered = true"
    @mouseleave="hovered = false"
    @focusin="focused = true"
    @focusout="focused = false"
  >
    <component :is="icons[variant]" aria-hidden="true" :class="variant" />
    <span :role="variant === 'error' || variant === 'warning' ? 'alert' : 'status'">{{
      ready ? message : ''
    }}</span>
    <slot />
    <AppTooltip side="top" :label="t('settings.close')">
      <button type="button" :aria-label="t('settings.close')" @click="emit('close')">
        <IconX aria-hidden="true" />
      </button>
    </AppTooltip>
  </div>
</template>
<style scoped>
.error {
  color: var(--error);
}
.warning {
  color: var(--warning);
}
.success {
  color: var(--success);
}
.info {
  color: var(--accent-text);
}
</style>
