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
  <div class="setting-row" role="group" :aria-labelledby="name">
    <span :id="name">{{ t(`settings.${name}`) }}</span>
    <div class="flex gap-0.5 rounded-xl border border-(--line) bg-(--field) p-1">
      <label
        v-for="option in options"
        :key="option"
        class="relative grid min-h-11 md:pointer-fine:min-h-8 min-w-11 place-items-center rounded-lg px-3 text-[13px] font-medium text-(--muted)"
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
  </div>
</template>
<style scoped>
label:has(:checked) {
  background: var(--surface);
  color: var(--text);
  font-weight: 600;
  box-shadow: 0 1px 4px #0002;
}
label:has(:focus-visible) {
  outline: 2px solid var(--focus);
}
</style>
