<script setup lang="ts">
import { IconLoader2 } from '@tabler/icons-vue'
import type { ButtonHTMLAttributes } from 'vue'
// Native attributes and listeners pass through $attrs.
interface Props extends /* @vue-ignore */ ButtonHTMLAttributes {
  type?: 'submit' | 'button' | 'reset'
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-text'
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
button {
  transition:
    background-color 0.14s,
    box-shadow 0.14s,
    translate 0.1s;
}
button[aria-busy='true'] {
  cursor: progress;
  opacity: 1;
}
.primary,
.danger,
.secondary {
  background-image: linear-gradient(#fff1, transparent 55%, #00000005);
  border: 1px solid transparent;
  font-weight: 550;
}
.danger-text {
  color: var(--error);
}
.danger {
  --button-fill: var(--error);
  --button-text: light-dark(white, #241013);
}
.primary,
.danger {
  background-color: var(--button-fill, var(--accent));
  box-shadow:
    inset 0 1px #ffffff45,
    inset 0 -1px 1px #0002,
    0 1px 2px #0002,
    0 2px 4px #0001;
  color: var(--button-text, var(--on-accent));
}
:is(.primary, .danger):is(:enabled:hover, .preview-hover) {
  background-color: color-mix(in srgb, var(--button-fill, var(--accent)) 85%, var(--surface));
}
.secondary {
  background-color: var(--surface);
  border-color: var(--field-edge);
  box-shadow:
    inset 0 1px #ffffff40,
    inset 0 -1px 1px #00000012,
    0 1px 2px #00000014,
    0 2px 4px #00000008;
  color: var(--text);
}
.secondary:is(:enabled:hover, .preview-hover) {
  background-color: var(--wash);
}
:is(.primary, .secondary, .danger):is(:enabled:active, .preview-pressed) {
  background-image: none;
  box-shadow: inset 0 2px 4px #0003;
  filter: brightness(0.94);
}
@media (prefers-reduced-motion: no-preference) {
  html:not([data-motion='on'])
    button:is(.primary, .secondary, .danger):is(:enabled:active, .preview-pressed) {
    translate: 0 1px;
  }
}
</style>
