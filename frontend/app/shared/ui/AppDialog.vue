<script setup lang="ts">
import { DialogRoot, DialogPortal, DialogOverlay, DialogContent, DialogTitle } from 'reka-ui'
defineProps<{
  title: string
  settings?: boolean
  drawer?: boolean
  anchor?: DOMRect
  returnFocus?: HTMLElement
}>()
const open = defineModel<boolean>({ required: true })
const viewportStyle = ref<Record<string, string>>({})
watchEffect((onCleanup) => {
  const viewport = window.visualViewport
  if (!open.value || !viewport) return
  function positionSheet() {
    if (!viewport) return
    viewportStyle.value = {
      '--visible-top': String(viewport.offsetTop) + 'px',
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
      <DialogOverlay class="shade" :class="{ blurred: settings }" />
      <DialogContent
        class="panel"
        :class="{ drawer, anchored: anchor, settings }"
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
  padding: 16px;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  border-radius: var(--radius-xl);
  box-shadow: var(--overlay-shadow);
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
  background: var(--menu);
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 12px;
}
@media (max-width: 767px) {
  .drawer {
    padding-top: max(12px, env(safe-area-inset-top));
    padding-left: max(12px, env(safe-area-inset-left));
    padding-bottom: max(12px, env(safe-area-inset-bottom));
  }
  .panel:not(.drawer) {
    inset: auto 0 var(--covered, 0px);
    max-height: var(--visible-height, 100dvh);
    padding-left: max(16px, env(safe-area-inset-left));
    padding-right: max(16px, env(safe-area-inset-right));
    transform: none;
    width: 100%;
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    padding-bottom: max(16px, env(safe-area-inset-bottom));
  }
}
.blurred {
  backdrop-filter: blur(3px);
}
.panel.settings {
  display: grid;
  grid-template-columns: 195px minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr);
  width: min(820px, 100% - 48px);
  @media (min-width: 768px) {
    top: calc(var(--visible-top, 0px) + var(--visible-height, 100dvh) / 2);
    height: min(680px, var(--visible-height, 100dvh) * 0.85);
  }
  overflow: hidden;
  padding: 0;
  border-radius: var(--radius-xl);
  box-shadow: 0 30px 100px #0005;
  animation: appear 180ms ease-out;
}
@keyframes appear {
  from {
    opacity: 0;
    scale: 0.98;
  }
}
@media (max-width: 767px) {
  .panel.settings {
    height: var(--visible-height, 100dvh);
    width: 100%;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto auto minmax(0, 1fr);
    padding: env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom)
      env(safe-area-inset-left);
    border: none;
    border-radius: 0;
  }
}
</style>
