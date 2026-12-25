<script setup lang="ts">
import { IconEye, IconEyeOff } from '@tabler/icons-vue'
import { AppField, AppTooltip } from '~/shared/ui'
import { t } from '~/shared/i18n'
const { hint = '', error = '' } = defineProps<{
  autocomplete: 'new-password' | 'current-password'
  hint?: string
  error?: string | undefined
}>()
const password = defineModel<string>({ required: true })
const visible = ref(false)
const action = computed(() =>
  visible.value ? t('account.hidePassword') : t('account.showPassword'),
)
const field = useTemplateRef<{ focus(): void }>('field')
defineExpose({ focus: () => field.value?.focus() })
</script>
<template>
  <AppField
    ref="field"
    v-model="password"
    :type="visible ? 'text' : 'password'"
    name="password"
    required
    :label="t('account.password')"
    :autocomplete="autocomplete"
    :hint="hint"
    :error="error"
  >
    <template #action>
      <AppTooltip side="top" :label="action">
        <button type="button" :aria-label="action" @click="visible = !visible">
          <IconEyeOff v-if="visible" aria-hidden="true" /><IconEye v-else aria-hidden="true" />
        </button>
      </AppTooltip>
    </template>
  </AppField>
</template>
