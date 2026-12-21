<script setup lang="ts">
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle } from 'reka-ui'
defineProps<{ title: string; drawer?: boolean; anchor?: DOMRect; returnFocus?: HTMLElement }>()
const open = defineModel<boolean>({ required: true })
const viewportStyle = ref<Record<string, string>>({})
watchEffect((onCleanup) => {
  const viewport = window.visualViewport
  if (!open.value || !viewport) return
  function positionSheet() {
    if (!viewport) return
    viewportStyle.value = {
      '--visible-height': String(viewport.height) + 'px',
      '--covered':
        String(Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)) + 'px',
    }
  }
  positionSheet()
  viewport.addEventListener('resize', positionSheet)
  viewport.addEventListener('scroll', positionSheet)
  onCleanup(() => {
    viewport.removeEventListener('resize', positionSheet)
    viewport.removeEventListener('scroll', positionSheet)
  })
})
</script>
<template>
  <DialogRoot v-model:open="open">
    <DialogPortal>
      <DialogOverlay class="shade" />
      <DialogContent
        class="panel"
        :class="{ drawer, anchored: anchor }"
        :style="[
          viewportStyle,
          anchor && { '--left': anchor.left + 'px', '--top': anchor.bottom + 6 + 'px' },
        ]"
        :aria-describedby="undefined"
        @close-auto-focus="
          (event) => {
            if (returnFocus?.isConnected) {
              event.preventDefault()
              returnFocus.focus()
            }
          }
        "
      >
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
@media (min-width: 768px) {
  .anchored {
    left: min(var(--left), 100% - 348px);
    top: min(var(--top), 30dvh);
    max-height: calc(70dvh - 8px);
    transform: none;
  }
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
  .drawer {
    padding-top: max(10px, env(safe-area-inset-top));
    padding-left: max(10px, env(safe-area-inset-left));
    padding-bottom: max(10px, env(safe-area-inset-bottom));
  }
  .panel:not(.drawer) {
    inset: auto 0 var(--covered, 0px);
    max-height: var(--visible-height, 100dvh);
    padding-left: max(18px, env(safe-area-inset-left));
    padding-right: max(18px, env(safe-area-inset-right));
    transform: none;
    width: 100%;
    border-radius: 16px 16px 0 0;
    padding-bottom: max(18px, env(safe-area-inset-bottom));
  }
}
</style>
