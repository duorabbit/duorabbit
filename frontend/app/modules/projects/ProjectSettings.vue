<script setup lang="ts">
import { dateTime, t } from '~/shared/i18n'
import { AppButton } from '~/shared/ui'
import { rememberProject } from './selection'
import { useProject } from './queries'
const props = defineProps<{ id: string }>()
const { missing, data: project, isFetching, isPaused, errorKey, refetch } = useProject(props.id)
watchEffect(() => {
  if (
    project.value &&
    !project.value.delete_at &&
    !errorKey.value &&
    !isFetching.value &&
    !isPaused.value
  )
    rememberProject(project.value.id)
})
</script>
<template>
  <section class="mx-auto w-[90%] max-w-3xl py-12">
    <h1>{{ t('projects.settings') }}</h1>
    <p v-if="isFetching || isPaused" role="status">{{ t('common.loading') }}</p>
    <template v-else-if="missing">
      <h2 class="my-5">{{ t('projects.missing') }}</h2>
      <NuxtLink class="underline" to="/projects">{{ t('common.goToProjects') }}</NuxtLink>
    </template>
    <template v-else-if="errorKey">
      <p role="alert">{{ t(errorKey) }}</p>
      <AppButton @click="refetch()">{{ t('common.retry') }}</AppButton>
    </template>
    <template v-else-if="project?.delete_at">
      <h2 class="mt-6">{{ t('projects.trashed') }}</h2>
      <p>{{ project.name }} <code>{{ project.id }}</code></p>
      <p>
        {{ t('projects.deadline') }}
        <time :datetime="project.delete_at"
          >{{ dateTime(new Date(project.delete_at), 'UTC') }} {{ t('projects.utc') }}</time
        >
      </p>
    </template>
    <template v-else-if="project">
      <section class="mt-8 rounded-xl border border-(--line) p-5">
        <h2>{{ project.name }}</h2>
        <code class="text-(--muted)">{{ project.id }}</code>
        <p class="mt-3 whitespace-pre-wrap">{{ project.description }}</p>
      </section>
      <dl class="mt-5 rounded-xl border border-(--line) p-5">
        <dt class="font-semibold">{{ t('projects.zone') }}</dt>
        <dd>{{ project.time_zone }}</dd>
        <dt class="mt-4 font-semibold">{{ t('projects.allowed') }}</dt>
        <dd>{{ project.allowed_domains.join(', ') || t('projects.allDomains') }}</dd>
      </dl>
    </template>
  </section>
</template>
