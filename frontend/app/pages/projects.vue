<script setup lang="ts">
import { AppShell } from '~/modules/shell'
import { useLogout } from '~/modules/account'
import { ThemeOptions } from '~/modules/settings'
import { ProjectsScreen } from '~/modules/projects'
defineProps<{ email: string; masked: boolean; firstVisit: boolean }>()
const creating = ref(false)
const { busy, message, signOut } = useLogout()
</script>
<template>
  <AppShell
    :email="email"
    :creating="creating"
    :masked="masked"
    :first-visit="firstVisit"
    :busy="busy"
    :message="message"
    @sign-out="signOut"
    @clear="message = ''"
  >
    <template #theme><ThemeOptions /></template>
    <ProjectsScreen v-model:creating="creating" :first-visit="firstVisit" />
  </AppShell>
</template>
