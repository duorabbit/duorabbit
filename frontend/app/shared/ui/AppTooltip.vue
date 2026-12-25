<script setup lang="ts">
import {
  injectDialogRootContext,
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
  TooltipPortal,
  TooltipContent,
} from 'reka-ui'
import { maskKey } from './maskKey'
defineProps<{
  label: string
  side?: 'top' | 'right'
  disabled?: boolean
  keepOpenOnClick?: boolean
}>()
// Reka sends Escape only to the top layer. Keep the dialog's single-Escape dismissal.
const dialog = injectDialogRootContext(null)
const open = ref(false)
// The portal lives outside the hidden page. Drop pending hover timers and the open state too.
const masked = inject(maskKey)
if (masked)
  watch(masked, () => {
    open.value = false
  })
function show() {
  open.value = true
}
</script>
<template>
  <slot v-if="disabled" :show="show" /><TooltipProvider v-else-if="!masked" :delay-duration="250">
    <TooltipRoot v-model:open="open" :disable-closing-trigger="keepOpenOnClick">
      <TooltipTrigger as-child><slot :show="show" /></TooltipTrigger>
      <TooltipPortal>
        <TooltipContent
          class="app-tooltip"
          :side="side ?? 'right'"
          :side-offset="8"
          :collision-padding="8"
          @escape-key-down="dialog?.onOpenChange(false)"
          >{{ label }}</TooltipContent
        >
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
<style>
.app-tooltip {
  background: var(--text);
  color: var(--surface);
  padding: 6px 9px;
  border-radius: 6px;
  font-size: 12px;
  z-index: 30;
  max-width: min(320px, var(--reka-tooltip-content-available-width));
  overflow-wrap: anywhere;
}
</style>
