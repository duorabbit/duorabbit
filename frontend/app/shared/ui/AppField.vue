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
        v-bind="{ ...$attrs, ...attributes }"
      >
        <slot />
      </select>
      <textarea
        v-else-if="type === 'textarea'"
        ref="field"
        v-model="value"
        v-bind="{ ...$attrs, ...attributes }"
      />
      <input
        v-else
        ref="field"
        v-model="value"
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
  font-size: 13px;
  font-weight: 540;
}
.control {
  position: relative;
  margin-top: 7px;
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
  background: var(--field);
  width: 100%;
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 11px 13px;
  min-height: 44px;
  line-height: 1.35;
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
  padding-right: 46px;
}
.message {
  margin-top: 6px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.5;
}
[role='alert'] {
  color: var(--error);
  font-size: 13px;
}
[aria-invalid='true'] {
  border-color: var(--error);
}
[aria-invalid='true']:focus {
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
