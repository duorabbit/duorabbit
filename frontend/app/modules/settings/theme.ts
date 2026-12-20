import { defineStore } from 'pinia'

export type Theme = 'system' | 'light' | 'dark'

function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem('theme')
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // Storage may be blocked by the browser.
  }
  return 'system'
}

export const useTheme = defineStore('theme', () => {
  const choice = ref(initialTheme())
  function select(theme: Theme) {
    choice.value = theme
    try {
      localStorage.setItem('theme', theme)
    } catch {
      // The choice still applies for this visit.
    }
  }
  return { choice, select }
})
