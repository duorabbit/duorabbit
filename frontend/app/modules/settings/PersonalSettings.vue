<script setup lang="ts">
import { IconUser, IconPalette, IconX } from '@tabler/icons-vue'
import { AppDialog } from '~/shared/ui'
import { t } from '~/shared/i18n'
defineProps<{ masked: boolean }>()
// Keep the route guard and pending password request alive while access checks hide the portal.
const content = useTemplateRef<HTMLElement>('content')
watch(content, (section, _, onCleanup) => {
  if (!section) return
  const observer = new ResizeObserver(() => {
    const focused = document.activeElement
    if (focused && section.contains(focused)) focused.scrollIntoView({ block: 'nearest' })
  })
  observer.observe(section)
  onCleanup(() => {
    observer.disconnect()
  })
})
const router = useRouter()
const account = computed(() => router.currentRoute.value.name === 'settings-account')
</script>
<template>
  <AppDialog
    settings
    :model-value="!masked"
    :title="t('settings.title')"
    @update:model-value="router.back()"
  >
    <header class="flex items-center justify-between">
      <h1>{{ t(account ? 'settings.account' : 'settings.appearance') }}</h1>
      <button :aria-label="t('settings.close')" @click="router.back()">
        <IconX aria-hidden="true" />
      </button>
    </header>
    <nav :aria-label="t('settings.title')">
      <h2 class="hidden md:block">{{ t('settings.title') }}</h2>
      <NuxtLink replace to="/settings/account" exact-active-class="current"
        ><IconUser aria-hidden="true" />{{ t('settings.account') }}</NuxtLink
      >
      <NuxtLink replace to="/settings/appearance" exact-active-class="current"
        ><IconPalette aria-hidden="true" />{{ t('settings.appearance') }}</NuxtLink
      >
    </nav>
    <section ref="content" :key="String(account)" />
  </AppDialog>
  <div hidden>
    <Teleport :to="content" :disabled="!content"><slot /></Teleport>
  </div>
</template>
<style scoped>
nav {
  background: var(--field);
  padding: 22px 14px;
  grid-area: 1/1/3/2;
  border-right: 1px solid var(--line);
}
h2 {
  padding: 4px 10px 24px;
}
h1 {
  font-size: 20px;
}
header {
  padding: 14px 20px 0 30px;
}
section {
  overflow: auto;
  overscroll-behavior: contain;
  padding: 0 30px 24px;
}
a {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  min-height: 44px;
  border-radius: 8px;
  font-weight: 500;
}
.current {
  background: color-mix(in srgb, var(--accent) 9%, transparent);
  color: var(--accent-text);
}
@media (max-width: 767px) {
  header {
    padding: 6px 8px 6px 16px;
  }
  nav {
    grid-area: auto;
    display: flex;
    padding: 4px 8px;
    border: 0;
  }
  a {
    flex: 1;
    justify-content: center;
    padding: 0 4px;
  }
  section {
    padding: 10px 16px 24px;
  }
}
</style>
