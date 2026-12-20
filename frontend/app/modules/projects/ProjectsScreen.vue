<script setup lang="ts">
import { t } from '~/shared/i18n'
defineProps<{ firstVisit?: boolean }>()
</script>
<template><h1>{{ t('projects.title') }}</h1></template>
