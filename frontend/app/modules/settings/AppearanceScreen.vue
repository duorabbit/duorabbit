<script setup lang="ts">
import { IconCheck, IconRestore } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import TypographySettings from './TypographySettings.vue'
import {
  useAppearance,
  sidebarOptions,
  densityOptions,
  motionOptions,
  themes,
  accents,
} from './theme'
import LayoutOption from './LayoutOption.vue'
const store = useAppearance()
</script>
<template>
  <div>
    <p class="mt-2 text-(--muted) text-caption">{{ t('settings.local') }}</p>
    <div class="studio">
      <fieldset>
        <legend class="sr-only">{{ t('settings.theme') }}</legend>
        <div class="grid grid-cols-3 gap-3 mb-2">
          <label v-for="theme in themes" :key="theme" :class="{ 'col-span-3': theme === 'system' }">
            <input
              type="radio"
              name="theme"
              class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              :checked="theme === store.choice"
              @change="store.select(theme)"
            />
            <span class="mini" aria-hidden="true">
              <svg
                v-for="palette in theme === 'system' ? ['light', 'graphite'] : [theme]"
                :key="palette"
                class="theme-preview"
                :class="[`theme-${palette}`, `accent-${store.accent}`]"
                viewBox="0 0 170 67"
                preserveAspectRatio="none"
              >
                <rect width="170" height="67" fill="var(--canvas)" />
                <rect
                  x="11"
                  y="9"
                  width="166"
                  height="65"
                  rx="6"
                  fill="var(--surface)"
                  stroke="var(--line)"
                />
                <path d="M50 9V67M60 40H160M60 55H160" stroke="var(--line)" />
                <rect x="18" y="18" width="25" height="5" rx="2" fill="var(--accent)" />
                <path
                  d="M19 32H40M19 41H35M19 50H41M61 21H89"
                  stroke="var(--muted)"
                  opacity=".35"
                  stroke-width="3"
                  stroke-linecap="round"
                />
                <path
                  d="M60 54L71 46 80 49 96 33 109 41 122 29 134 34 147 21 160 16V61H60Z"
                  fill="var(--series-primary)"
                  opacity=".12"
                />
                <path
                  d="M60 54L71 46 80 49 96 33 109 41 122 29 134 34 147 21 160 16"
                  fill="none"
                  stroke="var(--series-primary)"
                  stroke-width="2.5"
                  stroke-linejoin="round"
                />
              </svg>
            </span>
            <span class="flex items-center gap-1"
              ><IconCheck v-if="theme === store.choice" aria-hidden="true" />{{
                t(`settings.${theme}`)
              }}</span
            >
          </label>
        </div>
      </fieldset>
      <div class="setting-row" role="group" aria-labelledby="accent">
        <span id="accent">{{ t('settings.accent') }}</span>
        <div class="swatches flex flex-wrap">
          <label v-for="accent in accents" :key="accent" :title="t(`settings.${accent}`)">
            <input
              type="radio"
              name="accent"
              class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
              :aria-label="t(`settings.${accent}`)"
              :checked="accent === store.accent"
              @change="store.setAccent(accent)"
            />
            <span class="tone" :class="`accent-${accent}`"
              ><IconCheck v-if="accent === store.accent" aria-hidden="true"
            /></span>
          </label>
        </div>
      </div>
      <TypographySettings />
      <LayoutOption
        name="sidebar"
        :options="sidebarOptions"
        :selected="store.sidebar"
        @select="store.setSidebar"
      />
      <LayoutOption
        name="density"
        :options="densityOptions"
        :selected="store.density"
        @select="store.setDensity"
      />
      <LayoutOption
        name="motion"
        :options="motionOptions"
        :selected="store.motion"
        @select="store.setMotion"
      />
      <button type="button" class="mt-4 border border-(--line) text-sm" @click="store.reset">
        <IconRestore aria-hidden="true" />{{ t('settings.reset') }}
      </button>
    </div>
  </div>
</template>
<style scoped>
label {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  font-size: var(--text-caption);
  line-height: var(--text-caption--line-height);
  color: var(--muted);
  cursor: pointer;
}
label:has(:checked) {
  color: var(--text);
  font-weight: 600;
}
label:has(:focus-visible) {
  outline: 2px dashed var(--focus);
  outline-offset: 5px;
  border-radius: var(--radius-lg);
}
.mini {
  pointer-events: none;
  width: 100%;
  height: 67px;
  position: relative;
  overflow: hidden;
  border-radius: var(--radius-lg);
  border: 1px solid var(--line);
}
.mini svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}
.mini svg + svg {
  clip-path: polygon(66% 0, 100% 0, 100% 100%, 34% 100%);
}
.swatches label {
  width: 44px;
  height: 44px;
}
label:hover :is(.mini, .tone) {
  box-shadow: 0 0 0 2px var(--line);
}
:checked + :is(.mini, .tone) {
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

.studio {
  margin-top: 20px;
  max-width: 600px;
}
.studio :deep(.setting-row) {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  border-bottom: 1px solid var(--line);
  padding: var(--settings-padding, 8px) 0;
  font-size: 14px;
  font-weight: 550;
}
</style>
