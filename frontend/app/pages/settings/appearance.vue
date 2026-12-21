<script setup lang="ts">
import { AppearanceScreen } from '~/modules/settings'
defineProps<{ returnTo: string }>()
</script>
<template><AppearanceScreen :return-to="returnTo" /></template>
