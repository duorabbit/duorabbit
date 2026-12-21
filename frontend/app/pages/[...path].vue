<script setup lang="ts">
import { t } from '~/shared/i18n'
definePageMeta({ name: 'not-found' })
</script>
<template>
  <main class="grid place-content-center gap-5 px-6 text-center">
    <h1>{{ t('common.notFound') }}</h1>
    <NuxtLink class="underline" to="/projects">{{ t('common.goToProjects') }}</NuxtLink>
  </main>
</template>
