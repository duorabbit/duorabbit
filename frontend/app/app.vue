<template><NuxtPage /></template>
<style>
@import '@fontsource-variable/geist';
:root {
  color-scheme: light dark;
  --surface: light-dark(#fff, #17181c);
  --text: light-dark(#1b1e23, #f7f7fa);
  --accent: light-dark(#007974, #48dfc5);
  --on-accent: light-dark(white, #0f201e);
}
body {
  margin: 0;
  background: var(--surface);
  color: var(--text);
  font:
    1rem/1.5 'Geist Variable',
    sans-serif;
  letter-spacing: -0.02em;
}
main {
  box-sizing: border-box;
  min-height: 100dvh;
  display: grid;
  place-content: center;
  padding: 24px;
  text-align: center;
  overflow-wrap: anywhere;
}
h1 {
  font-size: clamp(1.625rem, 5vw, 2rem);
  letter-spacing: -0.04em;
}
button {
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  min-width: 44px;
  min-height: 44px;
  padding: 10px 20px;
  border: none;
  border-radius: 10px;
  background: var(--accent);
  color: var(--on-accent);
}
button:focus-visible {
  outline: 3px solid var(--accent);
  outline-offset: 3px;
}
</style>
