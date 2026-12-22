<script setup lang="ts">
import { t } from '~/shared/i18n'
</script>
<template>
  <details open class="mt-3 text-sm wrap-anywhere">
    <summary class="cursor-pointer font-medium">{{ t('projects.troubleshoot') }}</summary>
    <ul class="mt-2 grid list-disc gap-2 ps-5">
      <li>{{ t('projects.checkSource') }}</li>
      <li>{{ t('projects.checkBrowser') }}</li>
      <li>{{ t('projects.checkNetwork') }}</li>
      <li>{{ t('projects.checkDomains') }}</li>
    </ul>
  </details>
</template>
