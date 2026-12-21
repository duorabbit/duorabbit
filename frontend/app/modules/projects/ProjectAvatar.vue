<script setup lang="ts">
import type { Project } from './project'
import { usePicture } from './queries'
const props = defineProps<{ project: Pick<Project, 'id' | 'name' | 'has_picture'> }>()
const url = usePicture(() => props.project)
const failed = ref('')
</script>
<template>
  <span aria-hidden="true" class="avatar">
    <img
      v-if="url && failed !== url"
      :key="url"
      :src="url"
      alt=""
      class="size-full object-cover"
      @error="failed = url"
    />
    <template v-else>{{ Array.from(project.name)[0]?.toUpperCase() }}</template>
  </span>
</template>
<style scoped>
.avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: var(--avatar-size, 28px);
  aspect-ratio: 1;
  overflow: hidden;
  border-radius: 25%;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent-text);
  font-weight: 600;
}
</style>
