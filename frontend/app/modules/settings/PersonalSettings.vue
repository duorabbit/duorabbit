<script setup lang="ts">
import { IconUser, IconPalette, IconArrowLeft } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
defineProps<{ returnTo: string }>()
const router = useRouter()
</script>
<template>
  <div class="settings">
    <nav class="sidebar" :aria-label="t('settings.title')">
      <a
        :href="returnTo || '/'"
        class="flex items-center gap-2 min-h-11"
        @click.prevent="returnTo ? router.back() : router.replace('/')"
        ><IconArrowLeft aria-hidden="true" />{{ t('settings.back') }}</a
      >
      <div class="hidden md:block">
        <h2 class="mt-5">{{ t('settings.title') }}</h2>
        <p class="mt-7 mb-2 text-xs uppercase">{{ t('settings.personal') }}</p>
        <NuxtLink
          replace
          to="/settings/account"
          exact-active-class="current"
          class="flex items-center gap-2 rounded-lg p-3"
          ><IconUser aria-hidden="true" />{{ t('settings.account') }}</NuxtLink
        >
        <NuxtLink
          replace
          to="/settings/appearance"
          exact-active-class="current"
          class="flex items-center gap-2 rounded-lg p-3"
          ><IconPalette aria-hidden="true" />{{ t('settings.appearance') }}</NuxtLink
        >
      </div>
    </nav>
    <section class="mx-auto w-full max-w-[1150px] p-4 md:p-8">
      <slot />
    </section>
  </div>
</template>
<style scoped>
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
</style>
