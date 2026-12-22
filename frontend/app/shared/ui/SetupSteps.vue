<script setup lang="ts">
import { IconCheck } from '@tabler/icons-vue'
import { t } from '~/shared/i18n'
defineProps<{
  step: 'account' | 'project' | 'installation'
  standalone?: boolean
  entering?: boolean
  installed?: boolean
}>()
</script>
<template>
  <div
    role="group"
    :aria-label="t(standalone ? 'projects.setup' : 'account.firstSetup')"
    class="steps"
    :class="{ entering, complete: step === 'installation' }"
  >
    <span v-if="!standalone" :aria-current="step === 'account' ? 'step' : undefined">
      <i v-if="step === 'account'">{{ t('account.firstStep') }}</i>
      <i v-else class="done"
        ><span v-if="entering" aria-hidden="true" class="number">{{ t('account.firstStep') }}</span
        ><IconCheck aria-hidden="true" /><span class="sr-only">{{
          t('account.completed')
        }}</span></i
      >
      {{ t('account.accountStep') }}
    </span>
    <span :aria-current="step === 'project' ? 'step' : undefined">
      <i v-if="step === 'installation'" class="done"
        ><IconCheck aria-hidden="true" /><span class="sr-only">{{
          t('account.completed')
        }}</span></i
      >
      <i v-else>{{ t(standalone ? 'account.firstStep' : 'account.secondStep') }}</i
      >{{ t('account.projectStep') }}
    </span>
    <span :aria-current="step === 'installation' ? 'step' : undefined">
      <i v-if="installed"
        ><IconCheck aria-hidden="true" /><span class="sr-only">{{
          t('account.completed')
        }}</span></i
      >
      <i v-else>{{ t(standalone ? 'account.secondStep' : 'account.thirdStep') }}</i
      >{{ t('projects.installation') }}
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
  background:
    linear-gradient(var(--accent) 0 0) left / 0% 100% no-repeat,
    var(--line);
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
.steps > span[aria-current]::before,
.complete > span + span::before {
  background-size: 100% 100%;
}
.entering .done {
  position: relative;
  animation: finish 150ms ease;
}
.number {
  position: absolute;
  opacity: 0;
  color: var(--on-accent);
  animation: disappear 150ms ease;
}
.entering svg {
  stroke-dasharray: 24;
  animation: check 200ms 65ms ease-out backwards;
}
.entering > span[aria-current]::before {
  animation: connect 160ms 150ms ease backwards;
}
.entering [aria-current] i {
  animation: activate 170ms 260ms ease backwards;
}
.entering > span:first-child {
  animation: dim 150ms ease;
}
.entering [aria-current] {
  animation: highlight 150ms ease;
}
@keyframes finish {
  from {
    background: var(--accent);
  }
}
@keyframes disappear {
  from {
    opacity: 1;
  }
}
@keyframes check {
  from {
    stroke-dashoffset: 24;
  }
}
@keyframes connect {
  from {
    background-size: 0% 100%;
  }
}
@keyframes activate {
  from {
    background: transparent;
    color: var(--muted);
    border-color: var(--muted);
  }
}
@keyframes dim {
  from {
    color: var(--text);
  }
}
@keyframes highlight {
  from {
    color: var(--muted);
  }
}
@media (max-width: 450px), (min-width: 661px) and (max-width: 840px) {
  .steps {
    font-size: 13px;
    justify-content: space-between;
    gap: 2px;
  }
  .steps > span {
    gap: 3px;
  }
  i {
    width: 21px;
    height: 21px;
  }
  svg {
    width: 17px;
  }
  .steps > span + span::before {
    width: 6px;
    margin: 0;
  }
}
</style>
