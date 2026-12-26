<script setup lang="ts">
defineProps<{ palette: string; accent: string }>()
</script>
<template>
  <svg
    class="theme-preview"
    :class="[`theme-${palette}`, `accent-${accent}`]"
    viewBox="0 0 170 67"
    preserveAspectRatio="none"
  >
    <rect width="170" height="67" fill="var(--canvas)" />
    <rect x="11" y="9" width="166" height="65" rx="6" fill="var(--surface)" stroke="var(--line)" />
    <path d="M50 9V67M60 40H160M60 55H160" stroke="var(--line)" />
    <rect x="18" y="18" width="25" height="5" rx="2" fill="var(--accent)" />
    <path
      d="M19 32H40M19 41H35M19 50H41M61 21H89"
      stroke="var(--muted)"
      opacity=".35"
      stroke-width="3"
      stroke-linecap="round"
    />
    <path
      d="M60 54L71 46 80 49 96 33 109 41 122 29 134 34 147 21 160 16V61H60Z"
      fill="var(--series-primary)"
      opacity=".12"
    />
    <path
      d="M60 54L71 46 80 49 96 33 109 41 122 29 134 34 147 21 160 16"
      fill="none"
      class="primary-series"
      stroke="var(--series-primary)"
      stroke-width="2.5"
      stroke-linejoin="round"
    />
  </svg>
</template>
