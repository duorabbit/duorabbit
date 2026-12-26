import { defineStore } from 'pinia'

export const lightThemes = ['light', 'snow', 'paper'] as const
export const darkThemes = ['graphite', 'black', 'warm'] as const
export const themes = ['system', ...lightThemes, ...darkThemes] as const
export const accents = ['mono', 'teal', 'orange', 'lime', 'blue', 'violet'] as const
export const dataColors = ['tangerine', 'violet', 'cobalt', 'turquoise'] as const
export const fonts = ['geist', 'inter', 'manrope', 'jakarta', 'dm', 'system'] as const
export const labelModes = ['font', ...fonts] as const
export const numberModes = ['auto', 'same', ...fonts, 'geistMono', 'jetbrains', 'roboto'] as const
const pairs = {
  geist: 'geistMono',
  inter: 'roboto',
  manrope: 'jetbrains',
  jakarta: 'geistMono',
  dm: 'roboto',
  system: 'system',
} as const
const families = {
  geist: 'Geist',
  inter: 'Inter',
  manrope: 'Manrope',
  jakarta: 'Plus Jakarta Sans',
  dm: 'DM Sans',
  geistMono: 'Geist Mono',
  roboto: 'Roboto Mono',
  jetbrains: 'JetBrains Mono',
}
function family(font: keyof typeof families | 'system') {
  return font === 'system' ? 'system-ui' : `"${families[font]} Variable", system-ui`
}
export const sidebarOptions = ['floating', 'classic'] as const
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
  const savedTheme = preference('theme', [...themes, 'dark'] as const)
  const choice = ref<Theme>(savedTheme === 'dark' ? 'graphite' : savedTheme)
  const lightTheme = ref(preference('lightTheme', lightThemes))
  const darkTheme = ref(preference('darkTheme', darkThemes))
  watch(lightTheme, (value) => {
    persist('lightTheme', value)
  })
  watch(darkTheme, (value) => {
    persist('darkTheme', value)
  })
  const system = matchMedia('(prefers-color-scheme: dark)')
  const dark = ref(system.matches)
  function updateScheme() {
    dark.value = system.matches
  }
  system.addEventListener('change', updateScheme)
  onScopeDispose(() => {
    system.removeEventListener('change', updateScheme)
  })
  const palette = computed(() => {
    if (choice.value !== 'system') return choice.value
    return dark.value ? darkTheme.value : lightTheme.value
  })
  const accent = ref(preference('accent', accents))
  const dataColor = ref(preference('dataColor', dataColors))
  watch(dataColor, (value) => {
    persist('dataColor', value)
  })
  const font = ref(preference('font', fonts))
  const labelMode = ref(preference('chartLabels', labelModes))
  const numberMode = ref(preference('chartNumbers', numberModes))
  watch(font, (value) => {
    persist('font', value)
  })
  watch(labelMode, (value) => {
    persist('chartLabels', value)
  })
  watch(numberMode, (value) => {
    persist('chartNumbers', value)
  })
  const labels = computed(() => (labelMode.value === 'font' ? font.value : labelMode.value))
  const numbers = computed(() => {
    if (numberMode.value === 'auto') return pairs[labels.value]
    if (numberMode.value === 'same') return labels.value
    return numberMode.value
  })
  const typography = computed(() => ({
    '--face': family(font.value),
    '--chart-labels': family(labels.value),
    '--chart-numbers': family(numbers.value),
  }))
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
    lightTheme.value = lightThemes[0]
    darkTheme.value = darkThemes[0]
    font.value = 'geist'
    labelMode.value = 'font'
    numberMode.value = 'auto'
    select('system')
    setAccent(accents[0])
    dataColor.value = dataColors[0]
    setMotion('system')
    setDensity('comfortable')
    setSidebar(sidebarOptions[0])
  }
  return {
    font,
    labelMode,
    numberMode,
    labels,
    numbers,
    typography,
    choice,
    lightTheme,
    darkTheme,
    palette,
    motion,
    setMotion,
    density,
    setDensity,
    sidebar,
    setSidebar,
    accent,
    dataColor,
    select,
    setAccent,
    reset,
  }
})
