<script setup lang="ts">
import { AccountHeader } from '~/modules/account'
import { ProjectsScreen } from '~/modules/projects'
defineProps<{ email: string; firstVisit: boolean }>()
</script>
<template>
  <div>
    <AccountHeader :email="email" />
    <ProjectsScreen :first-visit="firstVisit" />
  </div>
</template>
