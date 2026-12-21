<script setup lang="ts">
import { AppShell } from '~/modules/shell'
import { useLogout } from '~/modules/account'
import { ThemeOptions } from '~/modules/settings'
import { ProjectsScreen, ProjectSettings } from '~/modules/projects'
definePageMeta({ alias: ['/', '/projects/:id([a-z0-9]+)/settings'], key: 'projects' })
const route = useRoute()
const id = computed(() => (typeof route.params.id === 'string' ? route.params.id : undefined))
defineProps<{ email: string; masked: boolean; firstVisit: boolean }>()
const creating = ref(false)
watch(id, () => {
  creating.value = false
})
function home() {
  creating.value = false
  void navigateTo('/projects')
}
const { busy, message, signOut } = useLogout()
const editor = useTemplateRef<InstanceType<typeof ProjectSettings>>('editor')
async function logout() {
  if (!editor.value || (await editor.value.leave())) await signOut()
}
</script>
<template>
  <AppShell
    :email="email"
    :creating="creating"
    :masked="masked"
    :first-visit="firstVisit"
    :busy="busy"
    :message="message"
    :detail="!!id"
    @home="home"
    @sign-out="logout"
    :dirty="editor?.dirty"
    @clear="message = ''"
  >
    <template #theme><ThemeOptions /></template>
    <ProjectSettings ref="editor" v-if="id" :masked="masked" :id="id" :key="id" />
    <ProjectsScreen
      v-else
      v-model:creating="creating"
      :landing="route.path === '/'"
      :masked="masked"
      :first-visit="firstVisit"
    />
  </AppShell>
</template>
