<script setup lang="ts">
import { AppToast, AppDialog, AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
import ProjectAvatar from './ProjectAvatar.vue'
import { useTrash } from './trash'
const { checkAgain, uncertain, target, result, notice, erase, change, disabled } = useTrash()
const typed = ref('')
watch(target, () => {
  typed.value = ''
})
const title = computed(() => (target.value?.delete_at ? t('projects.erase') : t('projects.move')))
function close() {
  uncertain.value = undefined
  result.value = undefined
  notice.value = undefined
}
const message = computed(() => {
  if (uncertain.value)
    return typeof uncertain.value === 'string'
      ? t('projects.eraseUnknown')
      : t('projects.trashUnknown')
  return (
    notice.value?.message ??
    (result.value?.delete_at ? t('projects.moved') : t('projects.restored'))
  )
})
</script>
<template>
  <AppDialog
    v-if="target"
    :model-value="true"
    :title="title"
    @update:model-value="target = undefined"
  >
    <h2>{{ title }}</h2>
    <div class="wrap-anywhere">
      <ProjectAvatar
        v-if="target.delete_at"
        :project="target"
        class="mt-4"
        style="--avatar-size: 50px"
      />
      <p class="mt-4 font-semibold">{{ target.name }}</p>
      <p>{{ target.allowed_domains.join(', ') || t('projects.allDomains') }}</p>
      <code>{{ target.id }}</code>
    </div>
    <template v-if="target.delete_at">
      <p class="my-4">{{ t('projects.irreversible') }}</p>
      <label
        >{{ t('projects.typeName') }}
        <input
          v-model="typed"
          autocomplete="off"
          class="my-3 min-h-11 w-full rounded-lg border border-(--line) bg-(--field) px-3"
        />
      </label>
    </template>
    <p v-else class="my-4">{{ t('projects.seven') }}</p>
    <div class="flex flex-wrap justify-end gap-2">
      <AppButton variant="secondary" @click="target = undefined">{{
        t('projects.cancel')
      }}</AppButton>
      <AppButton
        v-if="target.delete_at"
        variant="ghost"
        class="erase"
        :disabled="disabled || typed !== target.name"
        @click="erase(target, typed)"
        >{{ title }}</AppButton
      >
      <AppButton
        v-else
        variant="ghost"
        class="text-(--error)"
        :disabled="disabled"
        @click="change(target)"
        >{{ title }}</AppButton
      >
    </div>
  </AppDialog>
  <AppToast
    v-if="result || notice || uncertain"
    :key="message"
    :variant="uncertain ? 'warning' : (notice?.variant ?? 'success')"
    :message="message"
    :persistent="!!uncertain"
    @close="close"
  >
    <AppButton v-if="uncertain" :disabled="disabled" @click="checkAgain">{{
      t('projects.checkAgain')
    }}</AppButton>
    <AppButton v-else-if="result?.delete_at" :disabled="disabled" @click="change(result)">{{
      t('projects.undo')
    }}</AppButton>
    <NuxtLink
      v-else-if="result"
      class="underline"
      :to="`/projects/${result.id}/settings`"
      @click="close"
      >{{ t('projects.open') }}</NuxtLink
    >
  </AppToast>
</template>

<style scoped>
button.erase,
button.erase:enabled:hover {
  background: var(--error);
  color: light-dark(white, #241013);
}
</style>
