<script setup lang="ts">
import { t } from '~/shared/i18n'
import { AppShell } from '~/modules/shell'
import { useLogout } from '~/modules/account'
import { ThemeOptions } from '~/modules/settings'
import {
  useRecentProjects,
  useProjects,
  ProjectsScreen,
  ProjectForm,
  ProjectSettings,
} from '~/modules/projects'
definePageMeta({
  alias: ['/', '/projects/new', '/projects/:id([a-z0-9]+)/settings'],
  key: 'projects',
})
const route = useRoute()
const id = computed(() => (typeof route.params.id === 'string' ? route.params.id : undefined))
defineProps<{ email: string; masked: boolean; firstVisit: boolean }>()
const { active } = useProjects()
const recent = useRecentProjects(active)
const current = ref<string>()
watchEffect(() => {
  if (id.value) current.value = id.value
  else if (active.value && !active.value.some((site) => site.id === current.value))
    current.value = undefined
})
const router = useRouter()
const creating = computed(() => route.path === '/projects/new')
const created = ref('')
watch(id, (value) => {
  if (value !== created.value) created.value = ''
})
function confirm(projectId: string) {
  created.value = projectId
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
    :email="email"
    :sites="active"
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
    <template #theme><ThemeOptions /></template>
    <p
      v-if="id && created === id"
      role="status"
      class="mt-5 text-center font-medium text-(--accent-text)"
    >
      {{ t('projects.success') }}
    </p>
    <ProjectForm
      v-if="creating"
      ref="editor"
      :first="firstVisit"
      :masked="masked"
      @created="confirm"
      @cancel="home"
    />
    <ProjectSettings v-else-if="id" :id="id" ref="editor" :key="id" :masked="masked" />
    <ProjectsScreen v-else @create="create" :landing="route.path === '/'" :masked="masked" />
  </AppShell>
</template>
