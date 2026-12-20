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
  background: var(--accent);
  color: var(--on-accent);
  min-height: 45px;
  font-weight: 620;
}
.primary:enabled:hover {
  filter: brightness(0.94);
}
.secondary {
  color: var(--muted);
}
</style>
