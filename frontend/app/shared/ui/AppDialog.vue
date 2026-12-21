<script setup lang="ts">
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle } from 'reka-ui'
defineProps<{ title: string; drawer?: boolean }>()
const open = defineModel<boolean>({ required: true })
</script>
<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="shade" />
      <DialogContent class="panel" :class="{ drawer }" :aria-describedby="undefined">
        <DialogTitle class="sr-only">{{ title }}</DialogTitle>
        <slot />
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
<style scoped>
.shade,
.panel {
  position: fixed;
  z-index: 20;
}
.shade {
  inset: 0;
  background: #1012166b;
}
.panel {
  background: var(--surface);
  border: 1px solid var(--line);
  overflow: auto;
  max-height: 100dvh;
  width: min(340px, 100%);
  padding: 18px;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  border-radius: 16px;
  box-shadow: 0 12px 50px #0002;
}
.drawer {
  inset: 0 auto 0 0;
  transform: none;
  border-radius: 0;
  width: min(248px, 100%);
  background: var(--field);
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 10px;
}
@media (max-width: 767px) {
  .panel:not(.drawer) {
    inset: auto 0 0;
    transform: none;
    width: 100%;
    border-radius: 16px 16px 0 0;
    padding-bottom: max(18px, env(safe-area-inset-bottom));
  }
}
</style>
