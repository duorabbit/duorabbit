<script setup lang="ts">
import { t } from '~/shared/i18n'
defineProps<{ large?: boolean; compact?: boolean }>()
</script>
<template>
  <div class="brand" :class="{ large }">
    <svg aria-hidden="true" viewBox="0 0 64 64" fill="currentColor">
      <ellipse cx="32" cy="55" rx="31" ry="7" />
      <path
        fill="var(--surface)"
        stroke="currentColor"
        stroke-width="3"
        stroke-linejoin="round"
        d="M13 58Q8 46 24 38L11 19 13 5Q14 0 18 4L28 13 32 36 39 18 51 13Q54 12 55 16L60 26Q61 30 57 29L49 27 41 39Q56 46 51 58Q32 62 13 58Z"
      />
      <rect x="24" y="47" width="3" height="5" rx="1.5" />
      <rect x="37" y="47" width="3" height="5" rx="1.5" />
      <path d="M30 53h4l-2 2Z" /></svg
    >{{ compact ? '' : t('common.product') }}
  </div>
</template>
<style scoped>
.brand {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 21px;
  font-weight: 700;
  letter-spacing: -0.05em;
  line-height: 1.2;
}
svg {
  width: 33px;
  height: 34px;
  flex: none;
}
.large {
  --surface: var(--mast);
  color: white;
  flex-direction: column;
  gap: 18px;
  font-size: 30px;
  letter-spacing: -0.055em;
}
.large svg {
  width: 106px;
  height: 106px;
}
</style>
