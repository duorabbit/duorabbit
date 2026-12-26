<script setup lang="ts">
import { IconChevronDown } from '@tabler/icons-vue'
import { AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
import { fonts, labelModes, numberModes, useAppearance } from './theme'
const expanded = ref(false)
const store = useAppearance()
</script>
<template>
  <label class="setting-row"
    >{{ t('settings.font') }}
    <select v-model="store.font" class="inset-field">
      <option v-for="font in fonts" :key="font" :value="font">{{ t(`settings.${font}`) }}</option>
    </select>
  </label>
  <div class="setting-row">
    {{ t('settings.chart') }}
    <AppButton
      variant="secondary"
      :aria-expanded="expanded"
      aria-controls="chart-fonts"
      @click="expanded = !expanded"
    >
      {{ t('settings.customize') }}
      <IconChevronDown aria-hidden="true" :class="{ 'rotate-180': expanded }" />
    </AppButton>
  </div>
  <fieldset
    v-show="expanded"
    id="chart-fonts"
    class="relative min-w-0 pb-3 border-b border-(--line)"
  >
    <legend class="sr-only">{{ t('settings.chart') }}</legend>
    <label class="setting-row"
      >{{ t('settings.labels') }}
      <select v-model="store.labelMode" class="inset-field">
        <option v-for="mode in labelModes" :key="mode" :value="mode">
          {{ t(`settings.${mode}`) }}
        </option>
      </select>
    </label>
    <label class="setting-row"
      >{{ t('settings.numbers') }}
      <select v-model="store.numberMode" class="inset-field">
        <option v-for="mode in numberModes" :key="mode" :value="mode">
          {{ t(`settings.${mode}`) }}
        </option>
      </select>
    </label>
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
select,
button {
  font-weight: 500;
  font-size: var(--text-caption);
  line-height: var(--text-caption--line-height);
  cursor: pointer;
}
select {
  width: 175px;
  min-width: 0;
  min-height: 44px;
  padding: 0 8px;
  color: var(--text);
}
</style>
