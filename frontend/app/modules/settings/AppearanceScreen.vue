<script setup lang="ts">
import { IconCheck, IconRestore } from '@tabler/icons-vue'
import { AppButton } from '~/shared/ui'
import { t, formatNumber, formatPercent } from '~/shared/i18n'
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
  dataColors,
} from './theme'
import ThemePreview from './ThemePreview.vue'
import LayoutOption from './LayoutOption.vue'
const store = useAppearance()
const presets = [
  ['light', 'graphite'],
  ['snow', 'black'],
  ['paper', 'warm'],
] as const
const pairs = computed(() => [...presets, [store.lightTheme, store.darkTheme] as const])
function currentPair() {
  return pairs.value.findIndex(
    ([day, night]) => day === store.lightTheme && night === store.darkTheme,
  )
}
// Keep the editor open even if the first change happens to match a preset.
const selectedPair = ref(currentPair())
const sides = ['lightTheme', 'darkTheme'] as const
const previewSide = ref<(typeof sides)[number]>()
const preview = computed(() => (previewSide.value ? store[previewSide.value] : store.palette))
function choosePair(index: number) {
  if (selectedPair.value === index) return
  selectedPair.value = index
  previewSide.value = undefined
  const preset = presets[index]
  if (preset) {
    store.lightTheme = preset[0]
    store.darkTheme = preset[1]
  }
}
function followTheme() {
  selectedPair.value = currentPair()
  previewSide.value = undefined
}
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
              @change="
                store.select(theme);
                followTheme()
              "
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
        <div class="pairs">
          <button
            v-for="([day, night], index) in pairs"
            :key="index"
            type="button"
            class="preset"
            :aria-pressed="index === selectedPair"
            @click="choosePair(index)"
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
              index === presets.length
                ? t('settings.customPair')
                : t('settings.themePair', {
                    light: t(`settings.${day}`),
                    dark: t(`settings.${night}`),
                  })
            }}
          </button>
        </div>
        <div v-if="selectedPair === presets.length" class="grid grid-cols-2 gap-3">
          <label
            v-for="(options, key) in { lightTheme: lightThemes, darkTheme: darkThemes }"
            :key="key"
          >
            {{ t(`settings.${key}`) }}
            <select
              v-model="store[key]"
              class="inset-field min-h-11 w-full px-2 font-medium text-(--text)"
              @change="previewSide = key"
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
      <div class="setting-row" role="group" aria-labelledby="data-color">
        <span id="data-color">{{ t('settings.dataColor') }}</span>
        <div class="flex flex-wrap items-center gap-x-2">
          <span class="text-caption text-(--muted)">{{ t(`settings.${store.dataColor}`) }}</span>
          <div class="swatches flex">
            <label v-for="color in dataColors" :key="color" :title="t(`settings.${color}`)">
              <input
                v-model="store.dataColor"
                type="radio"
                name="dataColor"
                class="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                :aria-label="t(`settings.${color}`)"
                :value="color"
              />
              <span class="tone series" :class="`data-${color}`">
                <IconCheck v-if="color === store.dataColor" aria-hidden="true" />
              </span>
            </label>
          </div>
        </div>
      </div>
      <div role="group" :aria-label="t('settings.preview')" class="my-4">
        <div class="flex flex-wrap items-center gap-2 text-caption">
          {{ t('settings.preview') }}
          <template v-if="store.choice === 'system'">
            <button
              v-for="side in sides"
              :key="side"
              type="button"
              class="side"
              :aria-pressed="preview === store[side]"
              @click="previewSide = side"
            >
              {{ t(side === 'lightTheme' ? 'settings.day' : 'settings.night') }}
            </button>
          </template>
          <span class="ml-auto font-semibold" aria-live="polite">{{
            t(`settings.${preview}`)
          }}</span>
        </div>
        <div class="example theme-preview" :class="`theme-${preview}`">
          <div class="grid">
            <span class="text-caption">{{ t('settings.visitors') }}</span>
            <strong class="text-metric">{{ formatNumber(24863) }}</strong>
          </div>
          <div class="flex items-center gap-2 text-sm">
            <svg width="99" height="15" aria-hidden="true">
              <g
                v-for="column in 24"
                :key="column"
                :fill="column <= 18 ? 'var(--series-primary)' : 'var(--line)'"
              >
                <circle
                  v-for="row in 4"
                  :key="row"
                  :cx="1.5 + (column - 1) * 4.17"
                  :cy="1.35 + (row - 1) * 4.1"
                  r="1.35"
                />
              </g>
            </svg>
            <strong>{{ formatPercent(0.75) }}</strong>
          </div>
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
      <AppButton
        variant="secondary"
        class="mt-4 text-sm"
        @click="
          store.reset();
          followTheme()
        "
      >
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
.side {
  min-height: 44px;
  padding: 0 12px;
  background: var(--wash);
}
.side[aria-pressed='true'] {
  background: var(--text);
  color: var(--surface);
}
.example {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
  padding: 12px 16px;
  margin-top: 12px;
  font-family: var(--chart-labels);
}
@container (max-width: 340px) {
  .example {
    padding: 10px;
  }
}
strong {
  font-family: var(--chart-numbers);
  font-variant-numeric: tabular-nums lining-nums;
}
.pairs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}
@container (max-width: 490px) {
  .pairs {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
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
  width: calc(50% - 1px);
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

.series {
  background: var(--series-primary);
  color: light-dark(white, #181818);
}
.studio {
  container-type: inline-size;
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
@container (max-width: 400px) {
  .studio :deep(.setting-row) {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
