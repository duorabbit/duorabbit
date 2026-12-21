<script setup lang="ts">
import ProjectAvatar from './ProjectAvatar.vue'
import { IconCheck, IconPlus, IconWorld } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import ProjectActions from './ProjectActions.vue'
import RestoreProject from './RestoreProject.vue'
import { AppBrand, AppButton } from '~/shared/ui'
import SetupSteps from '~/shared/ui/SetupSteps.vue'

import { landingProject } from './selection'
import ProjectForm from './ProjectForm.vue'
import { useProjects } from './queries'
import type { Project } from './project'

const creating = defineModel<boolean>('creating', { default: false })
const completed = ref(false)
const saved = ref<Project>()
function confirm(project: Project) {
  saved.value = project
  completed.value = true
  creating.value = false
}

const checking = ref(false)
async function checkProjects() {
  creating.value = false
  checking.value = true
  // Cancel any list read started before the write, even with fresh cached data.
  const result = await refetch({ cancelRefetch: true })
  checking.value = !result.isSuccess
}

const props = defineProps<{
  masked: boolean
  inTrash?: boolean
  landing: boolean
  firstVisit?: boolean
}>()
const { active, trash, isFetching, isPaused, errorKey, refetch } = useProjects()
const projects = computed(() => (props.inTrash ? trash.value : active.value))
const router = useRouter()
watchEffect(() => {
  if (
    !props.landing ||
    props.masked ||
    !projects.value ||
    errorKey.value ||
    isFetching.value ||
    isPaused.value
  )
    return
  const target = landingProject(projects.value)
  void router.replace({
    path: target ? `/projects/${target.id}/settings` : '/projects',
    force: true,
  })
})
const search = ref('')
const matches = computed(() => {
  const term = search.value.trim().toLowerCase()
  return projects.value?.filter((project) =>
    [project.name, ...project.allowed_domains].some((value) => value.toLowerCase().includes(term)),
  )
})
</script>
<template>
  <ProjectForm
    v-if="creating"
    :first="projects?.length === 0"
    :show-steps="!!firstVisit && !completed && projects?.length === 0"
    @view="checkProjects"
    @cancel="creating = false"
    @created="confirm"
  />
  <section v-else class="projects" :class="{ confirmation: saved }">
    <div v-if="saved" class="text-center">
      <span class="mark mx-auto mb-4"><IconCheck aria-hidden="true" /></span>
      <h1>{{ t('projects.success') }}</h1>
      <p>{{ t('projects.ready') }}</p>
    </div>
    <template v-else>
      <div class="heading">
        <h1>{{ inTrash ? t('projects.trash') : t('projects.title') }}</h1>
        <AppButton v-if="!inTrash && projects?.length && !checking" @click="creating = true"
          ><IconPlus aria-hidden="true" />{{ t('projects.new') }}</AppButton
        >
      </div>
      <p v-if="isFetching || isPaused" role="status">{{ t('common.loading') }}</p>
      <div v-else-if="errorKey">
        <p role="alert">
          {{ t(errorKey) }} <span v-if="projects?.length">{{ t('projects.stale') }}</span>
        </p>
        <AppButton class="mt-4" @click="checking ? checkProjects() : refetch()">{{
          t('common.retry')
        }}</AppButton>
      </div>
      <div v-else-if="!checking && projects?.length === 0" class="empty">
        <template v-if="inTrash"
          ><AppBrand compact class="justify-center" />
          <h2 class="my-4">{{ t('projects.emptyTrash') }}</h2>
          <NuxtLink class="underline" :to="{ path: '/projects', force: true }">{{
            t('common.goToProjects')
          }}</NuxtLink></template
        >
        <template v-else>
          <SetupSteps v-if="firstVisit && !completed" class="justify-center" step="project" />
          <span v-else class="mark"><IconWorld aria-hidden="true" /></span>
          <h2>{{ t('projects.empty') }}</h2>
          <p>{{ t('projects.invitation') }}</p>
          <AppButton @click="creating = true"
            ><IconPlus aria-hidden="true" />{{ t('projects.new') }}</AppButton
          >
        </template>
      </div>
    </template>
    <template v-if="!landing && !saved && projects?.length">
      <input
        v-model="search"
        type="search"
        class="mb-4 min-h-11 w-full rounded-lg border border-(--line) bg-(--field) px-4"
        :aria-label="t('projects.search')"
        :placeholder="t('projects.searchHint')"
      />
      <p v-if="!matches?.length" role="status">{{ t('projects.noMatches') }}</p>
    </template>
    <ul v-if="!landing && (saved || projects?.length)">
      <li v-for="project in saved ? [saved] : matches" :key="project.id">
        <ProjectAvatar :project="project" style="--avatar-size: 50px" />
        <div>
          <h2>
            <NuxtLink
              v-if="!saved && !inTrash"
              :aria-label="project.name + ' ' + project.id"
              class="after:absolute after:inset-0 hover:underline"
              :to="`/projects/${project.id}/settings`"
              >{{ project.name }}</NuxtLink
            ><template v-else>{{ project.name }}</template>
          </h2>
          <code v-if="!saved">{{ project.id }}</code>
          <p>{{ project.allowed_domains.join(', ') || t('projects.allDomains') }}</p>
          <RestoreProject v-if="inTrash" :project="project" />
          <p v-else-if="project.description" class="description">{{ project.description }}</p>
        </div>
        <small v-if="!inTrash" class="flex flex-wrap items-center gap-2"
          >{{ project.time_zone }}<ProjectActions v-if="!saved && !masked" :project="project"
        /></small>
      </li>
    </ul>
    <AppButton v-if="saved" class="w-full" @click="saved = undefined">{{
      t('projects.view')
    }}</AppButton>
  </section>
</template>
<style scoped>
.projects {
  width: min(92%, 870px);
  margin: auto;
  padding: var(--page-padding, 68px) 0;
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
  margin-bottom: var(--section-gap, 28px);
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
  color: var(--accent-text);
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
  position: relative;
  display: grid;
  grid-template-columns: 50px minmax(0, 1fr) auto;
  align-items: center;
  gap: 15px;
  padding: var(--row-padding, 18px) 0;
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
