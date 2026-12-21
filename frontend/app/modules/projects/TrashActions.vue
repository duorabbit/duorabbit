<script setup lang="ts">
import { IconX } from '@tabler/icons-vue'
import { AppDialog, AppButton } from '~/shared/ui'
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
  notice.value = ''
}
let timer: number | undefined
function pause() {
  window.clearTimeout(timer)
}
function resume() {
  pause()
  if (!uncertain.value) timer = window.setTimeout(close, 8000)
}
watch([result, notice, uncertain], resume, { immediate: true })
onBeforeUnmount(pause)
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
  <div
    v-if="result || notice || uncertain"
    class="fixed top-16 left-1/2 z-10 flex w-max max-w-[94vw] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-(--line) bg-(--surface) p-3 shadow-lg"
    @mouseenter="pause"
    @mouseleave="resume"
    @focusin="pause"
    @focusout="resume"
  >
    <template v-if="uncertain">
      <span role="alert">{{
        typeof uncertain === 'string' ? t('projects.eraseUnknown') : t('projects.trashUnknown')
      }}</span>
      <AppButton :disabled="disabled" @click="checkAgain">{{ t('projects.checkAgain') }}</AppButton>
    </template>
    <span v-else role="status">{{
      notice || (result?.delete_at ? t('projects.moved') : t('projects.restored'))
    }}</span>
    <AppButton v-if="result?.delete_at" :disabled="disabled" @click="change(result)">{{
      t('projects.undo')
    }}</AppButton>
    <NuxtLink
      v-else-if="result"
      class="underline"
      :to="`/projects/${result.id}/settings`"
      @click="close"
      >{{ t('projects.open') }}</NuxtLink
    >
    <button :aria-label="t('settings.close')" @click="close"><IconX aria-hidden="true" /></button>
  </div>
</template>

<style scoped>
button.erase,
button.erase:enabled:hover {
  background: var(--error);
  color: light-dark(white, #241013);
}
</style>
