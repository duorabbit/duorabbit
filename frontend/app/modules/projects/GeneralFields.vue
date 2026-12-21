<script setup lang="ts">
import { t } from '~/shared/i18n'
import { AppField } from '~/shared/ui'
defineProps<{ disabled: boolean; creating?: boolean; namePlaceholder?: string | undefined }>()
const name = defineModel<string>('name', { required: true })
const description = defineModel<string>('description', { default: '' })
const nameField = useTemplateRef<{ focus(): void }>('nameField')
const descriptionField = useTemplateRef<{ focus(): void }>('descriptionField')
const nameError = ref('')
const descriptionError = ref('')
function trimSpace(value: string) {
  return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')
}
function validate() {
  const title = trimSpace(name.value)
  const notes = description.value.replaceAll('\r\n', '\n')
  const text = trimSpace(notes)
  nameError.value =
    !title || Array.from(title).length > 100 || /\p{Cc}/u.test(name.value)
      ? t('projects.invalidName')
      : ''
  descriptionError.value =
    Array.from(text).length > 500 || /\p{Cc}/u.test(notes.replace(/[\n\t]/g, ''))
      ? t('projects.invalidDescription')
      : ''
  if (nameError.value || descriptionError.value) {
    if (nameError.value) nameField.value?.focus()
    else descriptionField.value?.focus()
    return
  }
  return { name: title, description: text }
}
async function reject(field: 'name' | 'description') {
  if (field === 'name') nameError.value = t('projects.invalidName')
  else descriptionError.value = t('projects.invalidDescription')
  await nextTick()
  if (field === 'name') nameField.value?.focus()
  else descriptionField.value?.focus()
}
defineExpose({ validate, reject })
</script>
<template>
  <AppField
    ref="nameField"
    v-model="name"
    :placeholder="namePlaceholder"
    :disabled="disabled"
    :label="t('projects.name')"
    :error="nameError"
  />
  <AppField
    v-if="!creating"
    ref="descriptionField"
    v-model="description"
    :disabled="disabled"
    type="textarea"
    rows="4"
    :label="t('projects.description')"
    :error="descriptionError"
  />
</template>
