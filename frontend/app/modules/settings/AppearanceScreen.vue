<script setup lang="ts">
import { IconCheck, IconArrowLeft, IconPalette } from '@tabler/icons-vue'
import { t, formatNumber, dateRangeParts, formatPercent } from '~/shared/i18n'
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
defineProps<{ returnTo: string }>()
const store = useAppearance()
const router = useRouter()
const dates = dateRangeParts(Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 7))
</script>
<template>
  <div class="settings">
    <nav class="sidebar" :aria-label="t('settings.title')">
      <a
        :href="returnTo || '/projects'"
        class="flex items-center gap-2 min-h-11"
        @click.prevent="returnTo ? router.back() : router.replace('/projects')"
        ><IconArrowLeft aria-hidden="true" />{{ t('settings.back') }}</a
      >
      <div class="hidden md:block">
        <h2 class="mt-5">{{ t('settings.title') }}</h2>
        <p class="mt-7 mb-2 text-xs uppercase">{{ t('settings.personal') }}</p>
        <NuxtLink
          to="/settings/appearance"
          aria-current="page"
          class="current flex items-center gap-2 rounded-lg p-3"
          ><IconPalette aria-hidden="true" />{{ t('settings.appearance') }}</NuxtLink
        >
      </div>
    </nav>
    <section class="mx-auto w-full max-w-[1150px] p-4 md:p-8">
      <h1>{{ t('settings.appearance') }}</h1>
      <p class="mt-2">{{ t('settings.local') }}</p>
      <div class="studio">
        <div>
          <fieldset>
            <legend>{{ t('settings.theme') }}</legend>
            <div class="grid grid-cols-3 gap-1">
              <label v-for="theme in themes" :key="theme">
                <input
                  type="radio"
                  name="theme"
                  class="absolute inset-0 cursor-pointer opacity-0"
                  :checked="theme === store.choice"
                  @change="store.select(theme)"
                />
                <span class="mini" :class="theme"></span>
                <span class="flex items-center gap-1"
                  ><IconCheck v-if="theme === store.choice" aria-hidden="true" />{{
                    t(`settings.${theme}`)
                  }}</span
                >
              </label>
            </div>
          </fieldset>
          <fieldset class="my-6">
            <legend>{{ t('settings.accent') }}</legend>
            <div class="flex flex-wrap gap-1">
              <label v-for="accent in accents" :key="accent" :title="t(`settings.${accent}`)">
                <input
                  type="radio"
                  name="accent"
                  class="absolute inset-0 cursor-pointer opacity-0"
                  :aria-label="t(`settings.${accent}`)"
                  :checked="accent === store.accent"
                  @change="store.setAccent(accent)"
                />
                <span class="tone" :class="`accent-${accent}`"
                  ><IconCheck v-if="accent === store.accent" aria-hidden="true"
                /></span>
              </label>
            </div>
            <p class="mt-2">{{ t(`settings.${store.accent}`) }}</p>
          </fieldset>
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
          <button class="border border-(--line)" @click="store.reset">
            {{ t('settings.reset') }}
          </button>
        </div>
        <figure>
          <figcaption class="flex justify-between items-center">
            <h2>{{ t('settings.preview') }}</h2>
            <span>{{ t('settings.sample') }}</span>
          </figcaption>
          <div class="example">
            <p class="flex flex-wrap justify-between gap-1">
              <span>{{ t('settings.visitors') }}</span>
              <span
                ><span
                  v-for="(part, index) in dates"
                  :key="index"
                  :class="{ numeric: part.type === 'day' }"
                  >{{ part.value }}</span
                ></span
              >
            </p>
            <strong class="text-3xl">{{ formatNumber(24863) }}</strong>
            <svg viewBox="0 0 300 90" class="my-4 w-full" aria-hidden="true">
              <path d="M0 20H300M0 45H300M0 70H300" stroke="var(--line)" />
              <path
                d="M0 70L25 55 50 62 75 35 100 42 125 26 150 48 175 38 200 44 225 17 250 28 275 22 300 6"
                stroke="var(--accent)"
                stroke-width="3"
                fill="none"
              />
            </svg>
            <div
              v-for="(count, key) in { google: 9050, direct: 6286, github: 2117, social: 1382 }"
              :key="key"
              class="flex justify-between gap-3 py-[var(--preview-padding,8px)] border-t border-(--line)"
            >
              <span>{{ t(`settings.${key}`) }}</span><b>{{ formatNumber(count) }}</b>
            </div>
            <div
              class="flex justify-between gap-3 py-[var(--preview-padding,8px)] border-t border-(--line)"
            >
              <span>{{ t('settings.bounce') }}</span><b>{{ formatPercent(0.382) }}</b>
            </div>
          </div>
        </figure>
      </div>
    </section>
  </div>
</template>
<style scoped>
legend {
  font-weight: 600;
  margin-bottom: 10px;
}
label {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  cursor: pointer;
  border: 1px solid var(--line);
  border-radius: 10px;
  min-height: 44px;
  min-width: 44px;
  padding: 5px;
  position: relative;
}
label:has(:checked) {
  border-color: var(--focus);
  background: color-mix(in srgb, var(--accent) 7%, transparent);
}
label:has(:focus-visible) {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.mini {
  height: 44px;
  width: 100%;
  border-radius: 5px;
  border: 1px solid var(--line);
  background: linear-gradient(90deg, #eceef1 25%, white 25%);
}
.dark {
  background: linear-gradient(90deg, #34363c 25%, #191a20 25%);
}
.system {
  background: linear-gradient(115deg, #fff 50%, #191a20 50%);
}
.mini::before {
  content: '';
  display: block;
  margin: 10px 0 0 33%;
  width: 48%;
  height: 5px;
  border-radius: 4px;
  background: var(--accent);
  box-shadow: 0 10px #9297a5;
}
.tone {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: var(--accent);
  color: var(--on-accent);
}

nav {
  background: var(--field);
  padding: 10px 18px;
  position: sticky;
  top: 0;
  z-index: 1;
}
.current {
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  color: var(--accent-text);
}
.studio {
  display: flex;
  flex-direction: column-reverse;
  gap: var(--section-gap, 28px);
  margin-top: var(--section-gap, 28px);
}
.example {
  padding: 20px;
  border: 1px solid var(--line);
  border-radius: 14px;
  background: var(--field);
  margin-top: 14px;
  font-family: var(--chart-labels);
}
.example :is(strong, b, .numeric) {
  white-space: nowrap;
  font-family: var(--chart-numbers);
  font-variant-numeric: tabular-nums lining-nums;
}
p,
figcaption span {
  color: var(--muted);
}
@media (min-width: 768px) {
  .settings {
    display: grid;
    grid-template-columns: clamp(196px, 20vw, 248px) 1fr;
  }
  nav {
    top: var(--sidebar-gap, 0px);
    height: calc(100dvh - 2 * var(--sidebar-gap, 0px));
    border-right: 1px solid var(--line);
  }
}
@media (min-width: 920px) {
  .studio {
    display: grid;
    grid-template-columns: 0.85fr 1.15fr;
    align-items: start;
  }
  figure {
    position: sticky;
    top: 30px;
  }
}
</style>
