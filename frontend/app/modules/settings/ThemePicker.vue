<script setup lang="ts">
import ThemeOptions from './ThemeOptions.vue'
import { IconDeviceDesktop, IconMoon, IconSun, IconX } from '@tabler/icons-vue'
import {
  DialogOverlay,
  DialogRoot,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogClose,
  DialogPortal,
} from 'reka-ui'
import { t } from '~/shared/i18n'
import { useTheme } from './theme'

const props = defineProps<{ masked: boolean }>()
const theme = useTheme()
const open = ref(false)
watch(
  () => props.masked,
  (masked) => {
    if (masked) open.value = false
  },
)
const icons = { system: IconDeviceDesktop, light: IconSun, dark: IconMoon }
useHead(() => ({ htmlAttrs: { 'data-theme': theme.choice } }))

const picker = useTemplateRef<HTMLDivElement>('picker')
function focusChoice() {
  picker.value?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
}
</script>
<template>
  <DialogRoot v-if="!masked" v-model:open="open">
    <DialogTrigger class="theme-trigger" :aria-label="t('settings.theme')">
      <component :is="icons[theme.choice]" aria-hidden="true" />
    </DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="backdrop" />
      <DialogContent
        class="picker"
        :aria-describedby="undefined"
        @open-auto-focus.prevent="focusChoice"
      >
        <div class="flex items-center justify-between pl-3">
          <DialogTitle class="text-sm">{{ t('settings.theme') }}</DialogTitle>
          <DialogClose :aria-label="t('settings.close')"><IconX aria-hidden="true" /></DialogClose>
        </div>
        <div ref="picker"><ThemeOptions @select="open = false" /></div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>
<style scoped>
.theme-trigger {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 1;
  color: var(--muted);
}
.picker {
  position: absolute;
  top: 60px;
  right: 12px;
  z-index: 3;
  width: 210px;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 15px;
  padding: 8px;
  box-shadow: 0 12px 50px #0002;
  max-height: calc(100dvh - 72px);
  overflow: auto;
}
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 2;
}
@media (max-width: 660px) {
  .backdrop {
    background: #1012166b;
  }
  .picker {
    position: fixed;
    inset: auto 0 0;
    width: 100%;
    border-radius: 16px 16px 0 0;
    padding: 16px 18px max(18px, env(safe-area-inset-bottom));
    max-height: 95dvh;
  }
}
</style>
