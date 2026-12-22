<script setup lang="ts">
import { t } from '~/shared/i18n'
import { AppShell } from '~/modules/shell'
import { useLogout } from '~/modules/account'
import { ThemeOptions, useAppearance } from '~/modules/settings'
import {
  landingProject,
  ProjectForm,
  ProjectAvatar,
  provideTrash,
  TrashActions,
  useRecentProjects,
  useProjects,
  ProjectsScreen,
  ProjectSettings,
  ProjectInstallation,
} from '~/modules/projects'
definePageMeta({
  alias: ['/', '/projects/new', '/projects/trash', '/projects/:id([a-z0-9]+)/settings'],
  key: 'projects',
})
const appearance = useAppearance()

const inTrash = computed(() => props.projectRoute.path === '/projects/trash')
const id = computed(() => {
  if (typeof props.projectRoute.params.id === 'string') return props.projectRoute.params.id
  if (props.behindSettings && props.projectRoute.path === '/' && active.value)
    return landingProject(active.value)?.id
  return undefined
})
const props = defineProps<{
  email: string
  projectRoute: { path: string; params: Record<string, unknown> }
  behindSettings: boolean
  masked: boolean
  firstVisit: boolean
}>()
provideTrash(() => props.masked)
const { active, trash } = useProjects()
const recent = useRecentProjects(active)
const current = ref<string>()
watchEffect(() => {
  if (id.value) current.value = id.value
  else if (active.value && !active.value.some((site) => site.id === current.value))
    current.value = undefined
})
const router = useRouter()
const creating = computed(() => props.projectRoute.path === '/projects/new')
const created = ref<{ id: string; first: boolean }>()
watch(id, (value) => {
  if (value !== created.value?.id) created.value = undefined
})
function confirm(projectId: string) {
  created.value = { id: projectId, first: props.firstVisit }
  void router.replace('/projects/' + projectId + '/settings')
}
function create() {
  void router.push({ path: '/projects/new', force: true })
}
function home() {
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
    :theme="t(`settings.${appearance.choice}`)"
    :email="email"
    :in-trash="inTrash"
    :sites="active"
    :trash-count="trash?.length"
    :recent="recent"
    :current="current"
    :creating="creating"
    :masked="masked"
    :first-visit="firstVisit || !!created?.first"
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
    <template #theme="{ close }"><ThemeOptions @select="close" /></template>
    <ProjectForm
      v-if="creating"
      ref="editor"
      :first="firstVisit"
      :masked="masked"
      @created="confirm"
      @cancel="home"
    />
    <ProjectInstallation
      v-else-if="id && created?.id === id"
      :id="id"
      :key="id"
      :first="created.first"
      :masked="masked || behindSettings"
      @close="created = undefined"
    />
    <ProjectSettings
      v-else-if="id"
      :id="id"
      ref="editor"
      :key="id"
      :has-domains="!!active?.find((site) => site.id === id)?.allowed_domains.length"
      :masked="masked"
    />
    <ProjectsScreen
      v-else
      :key="String(inTrash)"
      :in-trash="inTrash"
      :landing="!behindSettings && props.projectRoute.path === '/'"
      :masked="masked"
      @create="create"
    />
  </AppShell>
</template>
