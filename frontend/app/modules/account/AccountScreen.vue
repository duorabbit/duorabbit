<script setup lang="ts">
import { t } from '~/shared/i18n'
defineProps<{ mode: 'setup' | 'login' }>()
</script>
<template><h1>{{ t(mode === 'setup' ? 'account.setup' : 'account.login') }}</h1></template>
