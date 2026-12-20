<script setup lang="ts">
import { t } from '~/shared/i18n'
import LoginScreen from './LoginScreen.vue'
defineProps<{ mode: 'setup' | 'login' }>()
</script>
<template>
  <h1 v-if="mode === 'setup'">{{ t('account.setup') }}</h1>
  <LoginScreen v-else />
</template>
