<script setup lang="ts">
import { IconSelector } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
const emit = defineEmits<{ click: [] }>()
const props = defineProps<{ email: string; compact: boolean }>()
const hue = computed(() =>
  Array.from(props.email).reduce((value, char) => (value * 31 + char.charCodeAt(0)) % 360, 0),
)
</script>
<template>
  <button
    :aria-label="t('shell.profile')"
    :title="email"
    aria-haspopup="dialog"
    @click="emit('click')"
  >
    <span aria-hidden="true" :style="{ background: 'hsl(' + hue + ' 48% 35%)' }">{{
      email.slice(0, 1).toUpperCase()
    }}</span>
    <template v-if="!compact"
      ><span class="truncate">{{ email }}</span><IconSelector aria-hidden="true"
    /></template>
  </button>
</template>
<style scoped>
button {
  min-width: 44px;
  max-width: 100%;
  padding: 0 6px;
}
span:first-child {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: 50%;
  color: white;
  font-weight: 600;
}
</style>
