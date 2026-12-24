<script setup lang="ts">
import {
  TooltipProvider,
  TooltipRoot,
  TooltipTrigger,
  TooltipPortal,
  TooltipContent,
} from 'reka-ui'
defineProps<{ label: string; disabled?: boolean; keepOpenOnClick?: boolean }>()
const open = ref(false)
function show() {
  open.value = true
}
</script>
<template>
  <slot v-if="disabled" :show="show" /><TooltipProvider v-else :delay-duration="250">
    <TooltipRoot v-model:open="open" :disable-closing-trigger="keepOpenOnClick">
      <TooltipTrigger as-child><slot :show="show" /></TooltipTrigger>
      <TooltipPortal>
        <TooltipContent class="tip" side="right" :side-offset="8" :collision-padding="8">{{
          label
        }}</TooltipContent>
      </TooltipPortal>
    </TooltipRoot>
  </TooltipProvider>
</template>
<style scoped>
:deep(.tip) {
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
