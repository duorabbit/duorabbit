<script setup lang="ts">
import { IconUser, IconPalette, IconX } from '@tabler/icons-vue'
import { AppDialog, AppTooltip } from '~/shared/ui'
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
      <AppTooltip side="top" :label="t('settings.close')">
        <button :aria-label="t('settings.close')" @click="router.back()">
          <IconX aria-hidden="true" />
        </button>
      </AppTooltip>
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
  background: var(--menu);
  padding: 24px 16px;
  grid-area: 1/1/3/2;
  border-right: 1px solid var(--line);
}
h2 {
  padding: 4px 12px 24px;
}
header {
  padding: 16px 20px 0 32px;
}
section {
  overflow: auto;
  overscroll-behavior: contain;
  padding: 0 32px 24px;
}
a {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 12px;
  min-height: 44px;
  border-radius: var(--radius-lg);
  font-weight: 500;
}
.current {
  background: var(--selection);
  color: var(--accent-text);
}
@media (max-width: 767px) {
  header {
    padding: 8px 8px 8px 16px;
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
    padding: 12px 16px 24px;
  }
}
</style>
