<script setup lang="ts">
import { IconLoader2 } from '@tabler/icons-vue'
import type { ButtonHTMLAttributes } from 'vue'
// Native attributes and listeners pass through $attrs.
interface Props extends /* @vue-ignore */ ButtonHTMLAttributes {
  type?: 'submit' | 'button' | 'reset'
  variant?: 'primary' | 'secondary' | 'ghost'
  busy?: boolean
  disabled?: boolean
}
withDefaults(defineProps<Props>(), { type: 'button', variant: 'primary' })
</script>
<template>
  <button :type="type" :class="variant" :disabled="busy || disabled" :aria-busy="busy">
    <IconLoader2 v-if="busy" aria-hidden="true" class="animate-spin" /><slot />
  </button>
</template>
<style scoped>
.primary,
.primary:enabled:hover {
  background: linear-gradient(#fff1, transparent 55%, #00000005) var(--accent);
  box-shadow:
    inset 0 1px #ffffff45,
    inset 0 -1px 1px #0002,
    0 1px 2px #0002,
    0 2px 4px #0001;
  color: var(--on-accent);
  font-weight: 620;
}
.primary:is(:enabled:hover, .preview-hover) {
  filter: brightness(0.94);
}
.primary:is(:enabled:active, .preview-pressed) {
  background-image: none;
  box-shadow: inset 0 2px 4px #0003;
  filter: brightness(0.94);
}
.secondary {
  color: var(--muted);
}
</style>
