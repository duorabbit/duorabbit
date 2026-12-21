<script setup lang="ts">
import { AppShell } from '~/modules/shell'
import { useLogout } from '~/modules/account'
import { ThemeOptions } from '~/modules/settings'
import {
  ProjectAvatar,
  provideTrash,
  TrashActions,
  useRecentProjects,
  useProjects,
  ProjectsScreen,
  ProjectSettings,
} from '~/modules/projects'
definePageMeta({
  alias: ['/', '/projects/trash', '/projects/:id([a-z0-9]+)/settings'],
  key: 'projects',
})
const route = useRoute()
const inTrash = computed(() => route.path === '/projects/trash')
const id = computed(() => (typeof route.params.id === 'string' ? route.params.id : undefined))
const props = defineProps<{ email: string; masked: boolean; firstVisit: boolean }>()
provideTrash(() => props.masked)
const { active, trash } = useProjects()
const recent = useRecentProjects(active)
const current = ref<string>()
watchEffect(() => {
  if (id.value) current.value = id.value
  else if (active.value && !active.value.some((site) => site.id === current.value))
    current.value = undefined
})
async function create() {
  if ((!id.value && !inTrash.value) || !(await router.push({ path: '/projects', force: true })))
    creating.value = true
}
const router = useRouter()
const creating = ref(false)
watch([id, inTrash], () => {
  creating.value = false
})
function home() {
  creating.value = false
  void router.push({ path: '/projects', force: true })
}
const { busy, message, signOut } = useLogout()
const editor = useTemplateRef<{ dirty: boolean; leave(): boolean | Promise<boolean> }>('editor')
async function logout() {
  if (!editor.value || (await editor.value.leave())) await signOut()
}
</script>
<template>
  <AppShell
    :email="email"
    :in-trash="inTrash"
    :sites="active"
    :trash-count="trash?.length"
    :recent="recent"
    :current="current"
    :creating="creating"
    :masked="masked"
    :first-visit="firstVisit"
    :busy="busy"
    :message="message"
    :detail="!!id"
    :dirty="editor?.dirty"
    @create="create"
    @home="home"
    @sign-out="logout"
    @clear="message = ''"
  >
    <template #avatar="{ site }"><ProjectAvatar :project="site" /></template>
    <TrashActions v-if="!masked" />
    <template #theme><ThemeOptions /></template>
    <ProjectSettings v-if="id" :id="id" ref="editor" :key="id" :masked="masked" />
    <ProjectsScreen
      v-else
      :key="String(inTrash)"
      v-model:creating="creating"
      :in-trash="inTrash"
      :landing="route.path === '/'"
      :masked="masked"
      :first-visit="firstVisit"
    />
  </AppShell>
</template>
