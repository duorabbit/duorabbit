<script setup lang="ts">
import { IconCheck, IconDeviceDesktop, IconMoon, IconSun } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import { useAppearance } from './theme'
const theme = useAppearance()
const emit = defineEmits<{ select: [] }>()
const menu = useTemplateRef<HTMLDivElement>('menu')
const options = {
  system: { icon: IconDeviceDesktop, label: t('settings.system') },
  light: { icon: IconSun, label: t('settings.light') },
  dark: { icon: IconMoon, label: t('settings.dark') },
}
function move(index: number) {
  const items = menu.value?.children
  if (items) (items[(index + items.length) % items.length] as HTMLElement).focus()
}
</script>
<template>
  <div ref="menu" role="menu" :aria-label="t('settings.theme')">
    <button
      v-for="({ label, icon }, key, index) in options"
      :key="key"
      type="button"
      role="menuitemradio"
      :aria-checked="theme.choice === key"
      :tabindex="theme.choice === key ? 0 : -1"
      @keydown.down.prevent="move(index + 1)"
      @keydown.up.prevent="move(index - 1)"
      @keydown.home.prevent="move(0)"
      @keydown.end.prevent="move(-1)"
      @click="
        theme.select(key);
        emit('select')
      "
    >
      <component :is="icon" aria-hidden="true" />{{ label
      }}<IconCheck v-if="theme.choice === key" class="ml-auto" aria-hidden="true" />
    </button>
  </div>
</template>
<style scoped>
[role='menuitemradio'] {
  justify-content: start;
  width: 100%;
}
[aria-checked='true'] {
  background: var(--selection);
  color: var(--accent-text);
}
</style>
