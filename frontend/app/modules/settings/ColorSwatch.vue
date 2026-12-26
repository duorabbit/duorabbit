<script setup lang="ts">
import { IconCheck } from '@tabler/icons-vue'

defineProps<{ name: 'accent' | 'dataColor'; label: string; color: string; checked: boolean }>()
defineEmits<{ select: [] }>()
</script>
<template>
  <label :title="label">
    <input
      type="radio"
      :name="name"
      class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      :aria-label="label"
      :value="color"
      :checked="checked"
      @change="$emit('select')"
    />
    <span class="tone" :class="name === 'accent' ? `accent-${color}` : `series data-${color}`">
      <IconCheck v-if="checked" aria-hidden="true" />
    </span>
  </label>
</template>
<style scoped>
label:hover .tone {
  box-shadow: 0 0 0 2px var(--line);
}
:checked + .tone {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.tone {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--on-accent);
}

.series {
  background: var(--series-primary);
  color: light-dark(white, #181818);
}
</style>
