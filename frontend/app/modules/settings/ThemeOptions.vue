<script setup lang="ts">
import { IconCheck } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import { themeIcons } from './themeIcons'
import { themes, useAppearance } from './theme'
const theme = useAppearance()
const emit = defineEmits<{ select: [] }>()
const menu = useTemplateRef<HTMLDivElement>('menu')
function move(index: number) {
  const items = menu.value?.children
  if (items) (items[(index + items.length) % items.length] as HTMLElement).focus()
}
</script>
<template>
  <div ref="menu" role="menu" :aria-label="t('settings.theme')">
    <button
      v-for="(key, index) in themes"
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
      <component :is="themeIcons[key]" aria-hidden="true" />{{ t(`settings.${key}`)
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
