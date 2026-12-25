<script setup lang="ts">
import ProjectAvatar from './ProjectAvatar.vue'
import { IconPlus, IconWorld } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
import ProjectActions from './ProjectActions.vue'
import RestoreProject from './RestoreProject.vue'
import { AppBrand, AppButton } from '~/shared/ui'
import { landingProject } from './selection'
import { useTrash } from './trash'
import { useProjects } from './queries'
defineEmits<{ create: [] }>()
const props = defineProps<{
  masked: boolean
  inTrash?: boolean
  landing: boolean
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
const heading = useTemplateRef<HTMLElement>('heading')
const list = useTemplateRef<HTMLUListElement>('list')
const { disabled } = useTrash()
let focusedRow: { id: string; index: number } | undefined

// A write can disable the focused button before its row disappears.
watch(
  [matches, disabled],
  ([rows, blocked]) => {
    if (props.masked || !rows || !focusedRow) {
      focusedRow = undefined
      return
    }
    const { id, index } = focusedRow
    const current = rows.findIndex((row) => row.id === id)
    if (current >= 0) {
      focusedRow.index = current
      return
    }
    if (blocked && props.inTrash) return
    focusedRow = undefined
    if (document.activeElement !== document.body) return
    const items = Array.from(list.value?.children ?? [])
    for (const item of [...items.slice(index), ...items.slice(0, index).reverse()]) {
      const button = item.querySelector<HTMLButtonElement>('button:enabled')
      if (button) {
        button.focus()
        return
      }
    }
    heading.value?.focus()
  },
  { flush: 'post' },
)
</script>
<template>
  <section class="projects">
    <div class="heading">
      <h1 ref="heading" tabindex="-1">{{ inTrash ? t('projects.trash') : t('projects.title') }}</h1>
      <AppButton v-if="!inTrash && projects?.length" @click="$emit('create')"
        ><IconPlus aria-hidden="true" />{{ t('projects.new') }}</AppButton
      >
    </div>
    <p v-if="isFetching || isPaused" role="status">{{ t('common.loading') }}</p>
    <div v-else-if="errorKey">
      <p role="alert">
        {{ t(errorKey) }} <span v-if="projects?.length">{{ t('projects.stale') }}</span>
      </p>
      <AppButton class="mt-4" @click="refetch()">{{ t('common.retry') }}</AppButton>
    </div>
    <div v-else-if="projects?.length === 0" class="empty">
      <template v-if="inTrash"
        ><AppBrand compact class="justify-center" />
        <h2 class="my-4">{{ t('projects.emptyTrash') }}</h2>
        <NuxtLink
          class="inline-flex min-h-11 items-center underline"
          :to="{ path: '/projects', force: true }"
          >{{ t('common.goToProjects') }}</NuxtLink
        ></template
      >
      <template v-else>
        <span class="mark"><IconWorld aria-hidden="true" /></span>
        <template v-if="trash?.length">
          <h2>{{ t('projects.noActive') }}</h2>
          <NuxtLink
            class="inline-flex min-h-11 items-center underline"
            :to="{ path: '/projects/trash', force: true }"
            >{{ t('projects.restoreFromTrash') }}</NuxtLink
          >
        </template>
        <template v-else>
          <h2>{{ t('projects.empty') }}</h2>
          <p>{{ t('projects.invitation') }}</p>
        </template>
        <AppButton @click="$emit('create')"
          ><IconPlus aria-hidden="true" />{{ t('projects.new') }}</AppButton
        >
      </template>
    </div>
    <template v-if="!landing && projects?.length">
      <input
        v-model="search"
        type="search"
        class="mb-4 min-h-11 w-full inset-field px-4"
        :aria-label="t('projects.search')"
        :placeholder="t('projects.searchHint')"
      />
      <p v-if="!matches?.length" role="status">{{ t('projects.noMatches') }}</p>
    </template>
    <ul v-if="!landing && projects?.length" ref="list">
      <li
        v-for="(project, index) in matches"
        :key="project.id"
        @focusin="focusedRow = { id: project.id, index }"
      >
        <ProjectAvatar :project="project" style="--avatar-size: 50px" />
        <div>
          <h2>
            <NuxtLink
              v-if="!inTrash"
              :aria-label="project.name + ' ' + project.id"
              class="after:absolute after:inset-0 hover:underline"
              :to="`/projects/${project.id}/settings`"
              >{{ project.name }}</NuxtLink
            ><template v-else>{{ project.name }}</template>
          </h2>
          <code>{{ project.id }}</code>
          <p>{{ project.allowed_domains.join(', ') || t('projects.allDomains') }}</p>
          <RestoreProject v-if="inTrash" :project="project" />
          <p v-else-if="project.description" class="description">{{ project.description }}</p>
        </div>
        <small v-if="!inTrash" class="flex flex-wrap items-center gap-2"
          >{{ project.time_zone }}<ProjectActions v-if="!masked" :project="project"
        /></small>
      </li>
    </ul>
  </section>
</template>
<style scoped>
.projects {
  width: min(92%, 870px);
  margin: auto;
  padding: var(--page-padding, 68px) 0;
}
.heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: var(--section-gap, 28px);
  flex-wrap: wrap;
}
.empty {
  border: 1px dashed var(--line);
  border-radius: var(--radius-xl);
  padding: 56px 16px;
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
  border-radius: var(--radius-xl);
}
.mark svg {
  width: 25px;
  height: 25px;
}
.empty .mark {
  margin: 0 auto 16px;
  border-radius: 50%;
}
p,
small {
  color: var(--muted);
  margin-top: 4px;
}
li {
  font-variant-numeric: tabular-nums;
  position: relative;
  display: grid;
  grid-template-columns: 50px minmax(0, 1fr) auto;
  align-items: center;
  gap: 16px;
  padding: var(--row-padding, 16px) 0;
  border-top: 1px solid var(--line);
}
li p,
small {
  font-size: var(--text-caption);
  line-height: var(--text-caption--line-height);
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
