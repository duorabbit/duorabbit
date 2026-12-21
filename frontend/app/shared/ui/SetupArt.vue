<script setup lang="ts">
import { formatHour, formatNumber, t } from '~/shared/i18n'
const cells = Array.from(
  { length: 168 },
  (_, i) => 0.09 + Math.sin(((i % 24) / 23) * Math.PI) ** 2 * (0.37 + 0.52 * Math.sin(i * 53) ** 2),
)
const hours = [0, 6, 12, 18, 23].map(formatHour)
const visitors = formatNumber(128)
</script>
<template>
  <div class="sample" aria-hidden="true">
    <div class="flex"><strong>{{ t('account.live') }}</strong>{{ t('account.week') }}</div>
    <div class="flex items-center"><b>{{ visitors }}</b>{{ t('account.activeVisitors') }}</div>
    <div class="grid">
      <i v-for="(opacity, index) in cells" :key="index" :style="{ opacity }" />
    </div>
    <div class="flex"><span v-for="label in hours" :key="label">{{ label }}</span></div>
  </div>
</template>
<style scoped>
.sample {
  width: min(280px, 100%);
  margin: 35px auto 0;
  padding: 16px;
  border: 1px solid #353840;
  border-radius: 14px;
  background: #24252d;
  color: #c7c8d3;
  font-size: 13px;
}
.sample .flex {
  justify-content: space-between;
}
.sample b {
  font-size: 25px;
  color: #fff;
  font-weight: 600;
}
.sample strong {
  font-weight: 450;
  color: white;
  display: flex;
  align-items: center;
  gap: 7px;
}
.sample strong:before {
  content: '';
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #37c394;
  box-shadow: 0 0 0 3px #37c39415;
}
.grid {
  display: grid;
  grid-template-columns: repeat(24, 1fr);
  gap: 2px;
  margin: 12px 0 9px;
}
.grid i {
  background: #b6efd7;
  aspect-ratio: 1;
  border-radius: 1px;
}
.sample .flex + .flex {
  margin-top: 6px;
}
.sample .flex:last-child {
  font-size: 12px;
}
</style>
