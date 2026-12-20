<script setup lang="ts">
import { IconCheck, IconPlus, IconWorld } from '@tabler/icons-vue'
import { useQuery } from '@tanstack/vue-query'
import { api } from '~/shared/api'
import { t } from '~/shared/i18n'
import { AppButton } from '~/shared/ui'
import SetupSteps from '~/shared/ui/SetupSteps.vue'

import ProjectForm from './ProjectForm.vue'
import { isProject, type Project } from './project'

const creating = ref(false)
const completed = ref(false)
const saved = ref<Project>()
function confirm(project: Project) {
  saved.value = project
  completed.value = true
  creating.value = false
}

function viewProjects() {
  creating.value = false
  saved.value = undefined
  void refetch()
}

defineProps<{ firstVisit?: boolean }>()
const emit = defineEmits<{ unauthenticated: [] }>()
const {
  data: projects,
  isFetching,
  error,
  refetch,
} = useQuery({
  queryKey: ['projects'],
  queryFn: async ({ signal }) => {
    if (!navigator.onLine) throw new Error('offline')
    const { data, response } = await api.GET('/api/projects', { signal })
    if (response.status === 401 && !signal.aborted) emit('unauthenticated')
    if (!Array.isArray(data) || !data.every(isProject)) throw new Error()
    return data.filter((project) => project.delete_at === undefined)
  },
  gcTime: 0,
  retry: false,
  networkMode: 'always',
  refetchOnReconnect: false,
  refetchOnWindowFocus: false,
})
const message = computed(() => {
  if (error.value?.message === 'offline' || !navigator.onLine) return t('errors.offline')
  return error.value instanceof TypeError ? t('errors.connection') : t('errors.server')
})
</script>
<template>
  <ProjectForm
    v-if="creating"
    :first="projects?.length === 0"
    :show-steps="!!firstVisit && !completed && projects?.length === 0"
    @view="viewProjects"
    @cancel="creating = false"
    @created="confirm"
    @unauthenticated="emit('unauthenticated')"
  />
  <section v-else class="projects" :class="{ confirmation: saved }">
    <div v-if="saved" class="text-center">
      <span class="mark mx-auto mb-4"><IconCheck aria-hidden="true" /></span>
      <h1>{{ t('projects.success') }}</h1>
      <p>{{ t('projects.ready') }}</p>
    </div>
    <template v-else>
      <div class="heading">
        <h1>{{ t('projects.title') }}</h1>
        <AppButton v-if="projects?.length" @click="creating = true"
          ><IconPlus aria-hidden="true" />{{ t('projects.new') }}</AppButton
        >
      </div>
      <p v-if="isFetching" role="status">{{ t('common.loading') }}</p>
      <div v-else-if="error">
        <p role="alert">{{ message }}</p>
        <AppButton class="mt-4" @click="refetch()">{{ t('common.retry') }}</AppButton>
      </div>
      <div v-else-if="projects?.length === 0" class="empty">
        <SetupSteps v-if="firstVisit && !completed" class="justify-center" step="project" />
        <span v-else class="mark"><IconWorld aria-hidden="true" /></span>
        <h2>{{ t('projects.empty') }}</h2>
        <p>{{ t('projects.invitation') }}</p>
        <AppButton @click="creating = true"
          ><IconPlus aria-hidden="true" />{{ t('projects.new') }}</AppButton
        >
      </div>
    </template>
    <ul v-if="saved || (!isFetching && !error && projects?.length)">
      <li v-for="project in saved ? [saved] : projects" :key="project.id">
        <span class="mark"><IconWorld aria-hidden="true" /></span>
        <div>
          <h2>{{ project.name }}</h2>
          <p>{{ project.allowed_domains.join(', ') || t('projects.allDomains') }}</p>
          <p v-if="project.description" class="description">{{ project.description }}</p>
        </div>
        <small>{{ project.time_zone }}</small>
      </li>
    </ul>
    <AppButton v-if="saved" class="w-full" @click="viewProjects">{{
      t('projects.view')
    }}</AppButton>
  </section>
</template>
<style scoped>
.projects {
  width: min(92%, 870px);
  margin: auto;
  padding: 68px 0;
}
.confirmation {
  max-width: 440px;
}
.confirmation ul {
  margin: 25px 0;
}
.confirmation li {
  grid-template-columns: 50px minmax(0, 1fr);
}
.confirmation small {
  grid-column: 2;
}
.heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  margin-bottom: 28px;
  flex-wrap: wrap;
}
.empty {
  border: 1px dashed var(--line);
  border-radius: 14px;
  padding: 55px 16px;
  text-align: center;
}
.empty button {
  margin: 24px auto 0;
}
.mark {
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--accent) 12%, transparent);
  color: var(--accent);
  width: 50px;
  height: 50px;
  border-radius: 13px;
}
.mark svg {
  width: 25px;
  height: 25px;
}
.empty .mark {
  margin: 0 auto 15px;
  border-radius: 50%;
}
p,
small {
  color: var(--muted);
  margin-top: 4px;
}
li {
  display: grid;
  grid-template-columns: 50px minmax(0, 1fr) auto;
  align-items: center;
  gap: 15px;
  padding: 18px 0;
  border-top: 1px solid var(--line);
}
li p,
small {
  font-size: 13px;
}
.description {
  white-space: pre-wrap;
}
@media (max-width: 660px) {
  .projects {
    width: 90%;
  }
  li {
    grid-template-columns: 50px minmax(0, 1fr);
    row-gap: 0;
    align-items: start;
  }
  small {
    grid-column: 2;
  }
}
</style>
