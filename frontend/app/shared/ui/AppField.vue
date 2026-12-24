<script setup lang="ts">
import type { InputHTMLAttributes, TextareaHTMLAttributes } from 'vue'
defineOptions({ inheritAttrs: false })
// Native attributes and listeners pass through $attrs.
interface Props extends /* @vue-ignore */ NativeAttributes {
  label: string
  hint?: string
  error?: string | undefined
  type?: 'text' | 'email' | 'password' | 'select' | 'textarea'
  id?: string
}
type NativeAttributes = Omit<InputHTMLAttributes, 'type' | 'id' | 'value' | 'autocomplete'> &
  Pick<TextareaHTMLAttributes, 'rows'> & { autocomplete?: string }
const { label, hint = '', error = '', id = '', type = 'text' } = defineProps<Props>()
const value = defineModel<string>({ default: '' })
const generated = useId()
const fieldId = computed(() => id || generated)
const field = useTemplateRef<HTMLElement>('field')
defineExpose({ focus: () => field.value?.focus() })
const attributes = computed(() => ({
  id: fieldId.value,
  'aria-invalid': error ? true : undefined,
  'aria-describedby': error || hint ? fieldId.value + '-message' : undefined,
}))
</script>
<template>
  <div class="min-w-0">
    <label :for="fieldId">{{ label }}</label>
    <div class="control" :class="{ leading: $slots.icon, trailing: $slots.action }">
      <span v-if="$slots.icon" aria-hidden="true"><slot name="icon" /></span>
      <select
        v-if="type === 'select'"
        ref="field"
        v-model="value"
        class="inset-field"
        v-bind="{ ...$attrs, ...attributes }"
      >
        <slot />
      </select>
      <textarea
        v-else-if="type === 'textarea'"
        ref="field"
        v-model="value"
        class="inset-field"
        v-bind="{ ...$attrs, ...attributes }"
      />
      <input
        v-else
        ref="field"
        v-model="value"
        class="inset-field"
        :type="type"
        v-bind="{ ...$attrs, ...attributes }"
      />
      <div v-if="$slots.action" class="action"><slot name="action" /></div>
    </div>
    <div v-if="hint || error" :id="fieldId + '-message'" class="message">
      <div v-if="hint">{{ hint }}</div>
      <div v-if="error" role="alert">{{ error }}</div>
    </div>
  </div>
</template>
<style scoped>
label {
  display: block;
  font-size: var(--text-caption);
  line-height: var(--text-caption--line-height);
  font-weight: 540;
}
.control {
  position: relative;
  margin-top: 8px;
}
.control span,
.action {
  position: absolute;
  color: var(--muted);
}
.control span {
  left: 12px;
  top: 13px;
  pointer-events: none;
}
.action {
  right: 1px;
  top: 0;
}
input,
select,
textarea {
  display: block;
  width: 100%;
  padding: 8px 12px;
  min-height: 44px;
  line-height: 20px;
  transition: border-color 0.18s;
}
select {
  text-overflow: ellipsis;
}
textarea {
  resize: vertical;
}
.leading :is(input, select, textarea) {
  padding-left: 36px;
}
.trailing :is(input, select, textarea) {
  padding-right: 48px;
}
.message {
  margin-top: 4px;
  color: var(--muted);
  font-size: 12px;
  line-height: 16px;
}
[role='alert'] {
  color: var(--error);
  font-size: var(--text-caption);
  line-height: var(--text-caption--line-height);
}
[aria-invalid='true'] {
  border-color: var(--error);
}
[aria-invalid='true']:focus {
  box-shadow: none;
  outline: 2px solid var(--error);
  outline-offset: -2px;
}
@media (max-width: 660px) {
  input,
  select,
  textarea {
    font-size: 16px;
  }
}
</style>
