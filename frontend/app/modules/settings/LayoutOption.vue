<script
  setup
  lang="ts"
  generic="T extends 'classic' | 'floating' | 'comfortable' | 'compact' | 'system' | 'on'"
>
import { t } from '~/shared/i18n'
defineProps<{ name: 'sidebar' | 'density' | 'motion'; options: readonly T[]; selected: T }>()
defineEmits<{ select: [value: T] }>()
</script>
<template>
  <fieldset class="mb-6 min-w-0">
    <legend class="mb-2 font-semibold">{{ t(`settings.${name}`) }}</legend>
    <div class="grid grid-cols-2 gap-1 rounded-xl border border-(--line) bg-(--field) p-1">
      <label
        v-for="option in options"
        :key="option"
        class="relative grid min-h-11 place-items-center rounded-lg text-sm"
      >
        <input
          type="radio"
          :name="name"
          :checked="selected === option"
          class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          @change="$emit('select', option)"
        />
        {{ t(`settings.${option}`) }}
      </label>
    </div>
  </fieldset>
</template>
<style scoped>
label:has(:checked) {
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent-text);
  font-weight: 600;
  box-shadow: 0 1px 4px #0002;
}
label:has(:focus-visible) {
  outline: 2px solid var(--focus);
}
</style>
