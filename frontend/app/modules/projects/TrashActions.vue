<script setup lang="ts">
import { IconX } from '@tabler/icons-vue'
import { AppDialog, AppButton } from '~/shared/ui'
import { t } from '~/shared/i18n'
import { useTrash } from './trash'
const { uncertain, target, result, error, change, disabled } = useTrash()
function close() {
  uncertain.value = undefined
  result.value = undefined
  error.value = ''
}
let timer: number | undefined
function pause() {
  window.clearTimeout(timer)
}
function resume() {
  pause()
  if (!uncertain.value) timer = window.setTimeout(close, 8000)
}
watch([result, error, uncertain], resume, { immediate: true })
onBeforeUnmount(pause)
</script>
<template>
  <AppDialog
    v-if="target"
    :model-value="true"
    :title="t('projects.move')"
    @update:model-value="target = undefined"
  >
    <h2>{{ t('projects.move') }}</h2>
    <p class="mt-4 font-semibold">{{ target.name }}</p>
    <p>{{ target.allowed_domains.join(', ') || t('projects.allDomains') }}</p>
    <code>{{ target.id }}</code>
    <p class="my-4">{{ t('projects.seven') }}</p>
    <div class="flex flex-wrap justify-end gap-2">
      <AppButton variant="secondary" @click="target = undefined">{{
        t('projects.cancel')
      }}</AppButton>
      <AppButton
        variant="ghost"
        class="text-(--error)"
        :disabled="disabled"
        @click="change(target)"
        >{{ t('projects.move') }}</AppButton
      >
    </div>
  </AppDialog>
  <div
    v-if="result || error || uncertain"
    class="fixed top-16 left-1/2 z-10 flex w-max max-w-[94vw] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-(--line) bg-(--surface) p-3 shadow-lg"
    @mouseenter="pause"
    @mouseleave="resume"
    @focusin="pause"
    @focusout="resume"
  >
    <template v-if="uncertain">
      <span role="alert">{{ t('projects.trashUnknown') }}</span>
      <AppButton :disabled="disabled" @click="change(uncertain, true)">{{
        t('projects.checkAgain')
      }}</AppButton>
    </template>
    <span v-else role="status">{{
      error || (result?.delete_at ? t('projects.moved') : t('projects.restored'))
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
