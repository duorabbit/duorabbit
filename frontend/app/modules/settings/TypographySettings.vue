<script setup lang="ts">
import { IconChevronDown } from '@tabler/icons-vue'
import { t, formatNumber } from '~/shared/i18n'
import { fonts, labelModes, numberModes, useAppearance } from './theme'
const expanded = ref(false)
const store = useAppearance()
</script>
<template>
  <label class="setting-row"
    >{{ t('settings.font') }}
    <select v-model="store.font">
      <option v-for="font in fonts" :key="font" :value="font">{{ t(`settings.${font}`) }}</option>
    </select>
  </label>
  <div class="setting-row">
    {{ t('settings.chart') }}
    <button
      type="button"
      class="border border-(--line)"
      :aria-expanded="expanded"
      aria-controls="chart-fonts"
      @click="expanded = !expanded"
    >
      {{ t('settings.customize') }}
      <IconChevronDown aria-hidden="true" :class="{ 'rotate-180': expanded }" />
    </button>
  </div>
  <fieldset v-show="expanded" id="chart-fonts" class="min-w-0 pb-3 border-b border-(--line)">
    <legend class="sr-only">{{ t('settings.chart') }}</legend>
    <label class="setting-row"
      >{{ t('settings.labels') }}
      <select v-model="store.labelMode">
        <option v-for="mode in labelModes" :key="mode" :value="mode">
          {{ t(`settings.${mode}`) }}
        </option>
      </select>
    </label>
    <label class="setting-row"
      >{{ t('settings.numbers') }}
      <select v-model="store.numberMode">
        <option v-for="mode in numberModes" :key="mode" :value="mode">
          {{ t(`settings.${mode}`) }}
        </option>
      </select>
    </label>
    <div class="example">
      <span>{{ t('settings.visitors') }}</span>
      <strong>{{ formatNumber(24863) }}</strong>
    </div>
    <p class="mt-2 text-sm text-(--muted)" aria-live="polite">
      {{
        t('settings.pair', {
          labels: t(`settings.${store.labels}`),
          numbers: t(`settings.${store.numbers}`),
        })
      }}
    </p>
  </fieldset>
</template>
<style scoped>
.example {
  display: flex;
  align-items: center;
  justify-content: space-between;
  background: var(--field);
  border-radius: 9px;
  padding: 10px 14px;
  margin-top: 12px;
  font-family: var(--chart-labels);
}
strong {
  font-family: var(--chart-numbers);
  font-variant-numeric: tabular-nums lining-nums;
  font-size: 20px;
}
select,
button {
  font-weight: 500;
  font-size: 13px;
  cursor: pointer;
}
select {
  width: 175px;
  min-width: 0;
  min-height: 44px;
  padding: 0 8px;
  background: var(--field);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 9px;
}
select:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
</style>
