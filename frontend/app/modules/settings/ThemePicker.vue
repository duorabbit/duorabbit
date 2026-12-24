<script setup lang="ts">
import { AppTooltip } from '~/shared/ui'
import ThemeOptions from './ThemeOptions.vue'
import { IconX } from '@tabler/icons-vue'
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
import { themeIcons } from './themeIcons'
import { useAppearance } from './theme'

const props = defineProps<{ masked: boolean }>()
const theme = useAppearance()
const open = ref(false)
watch(
  () => props.masked,
  (masked) => {
    if (masked) open.value = false
  },
)

const picker = useTemplateRef<HTMLDivElement>('picker')
function focusChoice() {
  picker.value?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus()
}
</script>
<template>
  <DialogRoot v-if="!masked" v-model:open="open">
    <AppTooltip side="top" :label="t('settings.theme')">
      <DialogTrigger class="theme-trigger" :aria-label="t('settings.theme')">
        <component :is="themeIcons[theme.choice]" aria-hidden="true" />
      </DialogTrigger>
    </AppTooltip>
    <DialogPortal>
      <DialogOverlay class="backdrop" />
      <DialogContent
        class="picker"
        :aria-describedby="undefined"
        @open-auto-focus.prevent="focusChoice"
      >
        <div class="flex items-center justify-between pl-3">
          <DialogTitle class="text-sm">{{ t('settings.theme') }}</DialogTitle>
          <AppTooltip side="top" :label="t('settings.close')">
            <DialogClose :aria-label="t('settings.close')"
              ><IconX aria-hidden="true"
            /></DialogClose>
          </AppTooltip>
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
  background: var(--menu);
  border: 1px solid var(--line);
  border-radius: var(--radius-xl);
  padding: 8px;
  box-shadow: var(--overlay-shadow);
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
    border-radius: var(--radius-xl) var(--radius-xl) 0 0;
    padding: 16px 16px max(16px, env(safe-area-inset-bottom));
    max-height: 95dvh;
  }
}
</style>
