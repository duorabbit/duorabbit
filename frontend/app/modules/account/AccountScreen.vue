<script setup lang="ts">
import { t } from '~/shared/i18n'
import SetupScreen from './SetupScreen.vue'
defineProps<{ mode: 'setup' | 'login' }>()
</script>
<template>
  <SetupScreen v-if="mode === 'setup'" />
  <h1 v-else>{{ t('account.login') }}</h1>
</template>
