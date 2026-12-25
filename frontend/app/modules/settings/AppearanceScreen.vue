<script setup lang="ts">
import { IconCheck, IconRestore } from '@tabler/icons-vue'
import { AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
import TypographySettings from './TypographySettings.vue'
import {
  useAppearance,
  sidebarOptions,
  densityOptions,
  motionOptions,
  themes,
  lightThemes,
  darkThemes,
  accents,
} from './theme'
import ThemePreview from './ThemePreview.vue'
import LayoutOption from './LayoutOption.vue'
const store = useAppearance()
const presets = [
  ['light', 'graphite'],
  ['snow', 'black'],
  ['paper', 'warm'],
] as const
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
              <ThemePreview
                v-for="palette in theme === 'system'
                  ? [store.lightTheme, store.darkTheme]
                  : [theme]"
                :key="palette"
                :palette="palette"
                :accent="store.accent"
              />
            </span>
            <span class="flex items-center gap-1"
              ><IconCheck v-if="theme === store.choice" aria-hidden="true" />{{
                t(`settings.${theme}`)
              }}</span
            >
          </label>
        </div>
      </fieldset>
      <div v-if="store.choice === 'system'" class="grid gap-3 my-4">
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="[day, night] in presets"
            :key="day"
            type="button"
            class="preset"
            :aria-pressed="store.lightTheme === day && store.darkTheme === night"
            @click="
              store.lightTheme = day;
              store.darkTheme = night
            "
          >
            <span class="flex gap-0.5 w-full" aria-hidden="true">
              <ThemePreview
                v-for="palette in [day, night]"
                :key="palette"
                :palette="palette"
                :accent="store.accent"
              />
            </span>
            {{
              t('settings.themePair', { light: t(`settings.${day}`), dark: t(`settings.${night}`) })
            }}
          </button>
        </div>
        <div class="grid grid-cols-2 gap-3">
          <label
            v-for="(options, key) in { lightTheme: lightThemes, darkTheme: darkThemes }"
            :key="key"
          >
            {{ t(`settings.${key}`) }}
            <select
              v-model="store[key]"
              class="inset-field min-h-11 w-full px-2 font-medium text-(--text)"
            >
              <option v-for="palette in options" :key="palette" :value="palette">
                {{ t(`settings.${palette}`) }}
              </option>
            </select>
          </label>
        </div>
      </div>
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
      <AppButton variant="secondary" class="mt-4 text-sm" @click="store.reset">
        <IconRestore aria-hidden="true" />{{ t('settings.reset') }}
      </AppButton>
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
label:has(input:checked) {
  color: var(--text);
  font-weight: 600;
}
label:has(input:focus-visible) {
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
.preset {
  flex-direction: column;
  gap: 4px;
  padding: 4px;
  border: 1px solid var(--line);
  font-size: var(--text-caption);
  line-height: var(--text-caption--line-height);
}
.preset svg {
  width: 50%;
  height: 32px;
  border-radius: 4px;
}
.preset[aria-pressed='true'] {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
  font-weight: 600;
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
