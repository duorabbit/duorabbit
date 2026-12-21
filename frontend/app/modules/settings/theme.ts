import { defineStore } from 'pinia'

export const themes = ['system', 'light', 'dark'] as const
export const accents = ['teal', 'orange', 'lime', 'blue', 'violet', 'mono'] as const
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
  function reset() {
    font.value = 'geist'
    labelMode.value = 'font'
    numberMode.value = 'auto'
    select('system')
    setAccent('teal')
  }
  return {
    font,
    labelMode,
    numberMode,
    labels,
    numbers,
    typography,
    choice,
    accent,
    select,
    setAccent,
    reset,
  }
})
