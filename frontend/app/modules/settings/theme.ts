import { defineStore } from 'pinia'

export const themes = ['system', 'light', 'dark'] as const
export const accents = ['teal', 'orange', 'lime', 'blue', 'violet', 'mono'] as const
type Theme = (typeof themes)[number]
type Accent = (typeof accents)[number]

function preference<T extends string>(key: string, options: readonly [T, ...T[]]) {
  try {
    const saved = localStorage.getItem(key)
    return options.find((option) => option === saved) ?? options[0]
  } catch {
    return options[0]
  }
}

function persist(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // The choice still applies for this visit.
  }
}

export const useAppearance = defineStore('appearance', () => {
  const choice = ref(preference('theme', themes))
  const accent = ref(preference('accent', accents))
  function select(theme: Theme) {
    choice.value = theme
    persist('theme', theme)
  }
  function setAccent(value: Accent) {
    accent.value = value
    persist('accent', value)
  }
  function reset() {
    select('system')
    setAccent('teal')
  }
  return { choice, accent, select, setAccent, reset }
})
