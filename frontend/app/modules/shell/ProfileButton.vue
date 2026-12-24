<script setup lang="ts">
import { IconSelector } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import ProfileAvatar from './ProfileAvatar.vue'
const button = useTemplateRef<HTMLButtonElement>('button')
defineExpose({
  focused: () => document.activeElement === button.value,
  focus: () => button.value?.focus({ preventScroll: true }),
})
const emit = defineEmits<{ click: [event: MouseEvent] }>()
defineProps<{ email: string; compact: boolean }>()
</script>
<template>
  <button
    ref="button"
    :aria-label="t('shell.profile')"
    :title="email"
    aria-haspopup="dialog"
    @click="emit('click', $event)"
  >
    <ProfileAvatar :email="email" />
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
</style>
