<script setup lang="ts">
import { ThemePicker } from '~/modules/settings'
</script>
<template><NuxtPage /><ThemePicker /></template>
<style>
@import 'tailwindcss';
@import '@fontsource-variable/geist';
:root {
  color-scheme: light dark;
  --surface: light-dark(#fff, #17181c);
  --text: light-dark(#1b1e23, #f7f7fa);
  --accent: light-dark(#007974, #48dfc5);
  --on-accent: light-dark(white, #0f201e);
  --muted: light-dark(#666c78, #a7acb8);
  --line: light-dark(#dfe2e6, #353840);
  --field: light-dark(#fafbfc, #212328);
  --error: light-dark(#ba3846, #ff999e);
  --focus: var(--accent);
  --mast: #202329;
  --face: 'Geist Variable', sans-serif;
}
:root[data-theme='dark'] {
  color-scheme: dark;
}
:root[data-theme='light'] {
  color-scheme: light;
}
body {
  background: var(--surface);
  color: var(--text);
  font: 14px/1.4 var(--face);
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}
main {
  min-height: 100dvh;
}
h1 {
  font-size: 28px;
  letter-spacing: -0.048em;
  line-height: 1.18;
  font-weight: 620;
}
h2 {
  font-size: 17px;
  letter-spacing: -0.035em;
  font-weight: 600;
}
button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  cursor: pointer;
  border-radius: 8px;
  min-height: 44px;
  min-width: 44px;
  padding: 0 12px;
  font-weight: 500;
  transition: background 0.18s;
}
button:disabled {
  cursor: default;
  opacity: 0.6;
}
button:enabled:hover {
  background-color: color-mix(in srgb, currentColor 7%, transparent);
}
:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 2px;
}
.tabler-icon {
  width: 18px;
  height: 18px;
  flex: none;
  stroke-width: 1.65;
}
@media (max-width: 660px) {
  h1 {
    font-size: 25px;
  }
}
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition: none !important;
    animation: none !important;
    scroll-behavior: auto !important;
  }
}
</style>
