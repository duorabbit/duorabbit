<script setup lang="ts">
import SetupScreen from './SetupScreen.vue'
import LoginScreen from './LoginScreen.vue'
defineProps<{ mode: 'setup' | 'login' }>()
</script>
<template>
  <SetupScreen v-if="mode === 'setup'" />
  <LoginScreen v-else />
</template>
