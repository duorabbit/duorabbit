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
const props = defineProps<{
  variant: keyof typeof icons
  message?: string
  persistent?: boolean
  pending?: boolean
}>()
const emit = defineEmits<{ close: [] }>()
// Mount the live region before adding its text so screen readers announce the change.
const ready = ref(false)
watchPostEffect(() => {
  ready.value = !!props.message
})
// A dismissed notification may fade, but its controls must stop working immediately.
function leave(element: Element, done: () => void) {
  const active = document.activeElement
  if (active instanceof HTMLElement && element.contains(active)) active.blur()
  element.setAttribute('inert', '')
  element.setAttribute('aria-hidden', 'true')
  const [animation] = element.getAnimations()
  if (animation) void Promise.allSettled([animation.finished]).finally(done)
  else done()
}
const covered = ref(0)
watchEffect((cleanup) => {
  const viewport = window.visualViewport
  if (!props.message || !viewport) return
  const position = () => {
    covered.value = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
  }
  position()
  viewport.addEventListener('resize', position)
  viewport.addEventListener('scroll', position)
  cleanup(() => {
    viewport.removeEventListener('resize', position)
    viewport.removeEventListener('scroll', position)
  })
})
const hovered = ref(false)
const focused = ref(false)
watchEffect((cleanup) => {
  if (!props.message) {
    hovered.value = false
    focused.value = false
    return
  }
  if (props.pending || props.persistent || hovered.value || focused.value) return
  const timer = window.setTimeout(() => {
    emit('close')
  }, 8000)
  cleanup(() => {
    window.clearTimeout(timer)
  })
})
</script>
<template>
  <!-- Unmount the entire region immediately on masking or replacement, even during a fade. -->
  <div class="contents">
    <Transition :css="false" @leave="leave">
      <div
        v-if="message"
        :style="{ '--covered': covered + 'px' }"
        class="toast fixed left-1/2 z-10 flex w-max max-w-[94vw] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-(--line) bg-(--surface) p-3"
        @mouseenter="hovered = true"
        @mouseleave="hovered = false"
        @focusin="focused = true"
        @focusout="focused = false"
      >
        <div class="flex min-w-0 items-center gap-2 wrap-anywhere">
          <component :is="icons[variant]" aria-hidden="true" class="shrink-0" :class="variant" />
          <span :role="variant === 'error' || variant === 'warning' ? 'alert' : 'status'">{{
            ready ? message : ''
          }}</span>
        </div>
        <div v-if="!pending" class="ml-auto flex items-center gap-2">
          <slot />
          <AppTooltip side="top" :label="t('settings.close')">
            <button type="button" :aria-label="t('settings.close')" @click="emit('close')">
              <IconX aria-hidden="true" />
            </button>
          </AppTooltip>
        </div>
      </div>
    </Transition>
  </div>
</template>
<style scoped>
.toast {
  top: calc(64px + env(safe-area-inset-top));
  box-shadow: var(--menu-shadow);
}
@media (max-width: 767px) {
  /* Leave the focused heading visible after the last row disappears. */
  .toast {
    top: auto;
    bottom: max(72px + env(safe-area-inset-bottom), var(--covered) + 8px);
  }
}
@media (prefers-reduced-motion: no-preference) {
  html:not([data-motion='on']) .toast {
    animation: arrive 160ms ease-out;
  }
  html:not([data-motion='on']) .toast[inert] {
    animation: dismiss 120ms ease-in forwards;
  }
}
@keyframes arrive {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }
}
@keyframes dismiss {
  to {
    opacity: 0;
    transform: translateY(-4px);
  }
}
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
