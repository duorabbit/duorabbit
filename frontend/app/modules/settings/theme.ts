import { defineStore } from 'pinia'

export const themes = ['system', 'light', 'dark'] as const
export const accents = ['teal', 'orange', 'lime', 'blue', 'violet', 'mono'] as const
export const sidebarOptions = ['classic', 'floating'] as const
export const densityOptions = ['comfortable', 'compact'] as const
export const motionOptions = ['system', 'on'] as const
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
  const sidebar = ref(preference('sidebar', sidebarOptions))
  function setSidebar(value: (typeof sidebarOptions)[number]) {
    sidebar.value = value
    persist('sidebar', value)
  }
  const density = ref(preference('density', densityOptions))
  function setDensity(value: (typeof densityOptions)[number]) {
    density.value = value
    persist('density', value)
  }
  const motion = ref(preference('motion', motionOptions))
  function setMotion(value: (typeof motionOptions)[number]) {
    motion.value = value
    persist('motion', value)
  }
  function reset() {
    select('system')
    setAccent('teal')
    setMotion('system')
    setDensity('comfortable')
    setSidebar('classic')
  }
  return {
    choice,
    motion,
    setMotion,
    density,
    setDensity,
    sidebar,
    setSidebar,
    accent,
    select,
    setAccent,
    reset,
  }
})
