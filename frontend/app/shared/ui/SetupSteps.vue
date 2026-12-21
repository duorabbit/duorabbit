<script setup lang="ts">
import { IconCheck } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
defineProps<{ step: 'account' | 'project' }>()
</script>
<template>
  <div role="group" :aria-label="t('account.firstSetup')" class="steps">
    <span :aria-current="step === 'account' ? 'step' : undefined">
      <i v-if="step === 'account'">{{ t('account.firstStep') }}</i>
      <i v-else class="done"
        ><IconCheck aria-hidden="true" /><span class="sr-only">{{
          t('account.completed')
        }}</span></i
      >
      {{ t('account.accountStep') }}
    </span>
    <span :aria-current="step === 'project' ? 'step' : undefined">
      <i>{{ t('account.secondStep') }}</i>{{ t('account.projectStep') }}
    </span>
  </div>
</template>
<style scoped>
.steps,
.steps > span {
  display: flex;
  align-items: center;
  gap: 8px;
}
.steps {
  gap: 12px;
  margin-bottom: 26px;
  color: var(--muted);
}
.steps > span + span::before {
  content: '';
  width: 18px;
  height: 1px;
  background: var(--muted);
  opacity: 0.65;
  margin-right: 4px;
}
i {
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  border: 1px solid var(--muted);
  font: inherit;
}
.done {
  color: var(--accent-text);
  border-color: currentColor;
}
[aria-current] {
  color: var(--text);
}
[aria-current] i {
  color: var(--on-accent);
  background: var(--accent);
  border-color: transparent;
}
@media (max-width: 380px) {
  .steps {
    font-size: 13px;
    gap: 7px;
  }
  .steps > span + span::before {
    width: 12px;
    margin: 0;
  }
}
</style>
