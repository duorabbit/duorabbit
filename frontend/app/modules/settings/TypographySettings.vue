<script setup lang="ts">
import { t } from '~/shared/i18n'
import { fonts, labelModes, numberModes, useAppearance } from './theme'
const store = useAppearance()
</script>
<template>
  <label
    >{{ t('settings.font') }}
    <select v-model="store.font">
      <option v-for="font in fonts" :key="font" :value="font">{{ t(`settings.${font}`) }}</option>
    </select>
  </label>
  <fieldset class="my-6">
    <legend class="mb-2 font-semibold">{{ t('settings.chart') }}</legend>
    <div class="modes">
      <label
        >{{ t('settings.labels') }}
        <select v-model="store.labelMode">
          <option v-for="mode in labelModes" :key="mode" :value="mode">
            {{ t(`settings.${mode}`) }}
          </option>
        </select>
      </label>
      <label
        >{{ t('settings.numbers') }}
        <select v-model="store.numberMode">
          <option v-for="mode in numberModes" :key="mode" :value="mode">
            {{ t(`settings.${mode}`) }}
          </option>
        </select>
      </label>
    </div>
    <p class="mt-2 text-(--muted)" aria-live="polite">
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
.modes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 155px), 1fr));
  gap: 10px;
}
label {
  display: grid;
  gap: 6px;
  font-weight: 500;
  min-width: 0;
}
select {
  width: 100%;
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
