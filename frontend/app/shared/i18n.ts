import en from './en.json'

export const parameters = {
  'errors.retryAfter.one': ['seconds'],
  'errors.retryAfter.other': ['seconds'],
  'projects.created': ['name', 'timeZone'],
} as const

type Key = keyof typeof en
type Named = keyof typeof parameters
type Values<K extends Named> = Record<(typeof parameters)[K][number], string | number>

export function createI18n(locale: string, messages: Partial<typeof en>) {
  const numbers = new Intl.NumberFormat(locale)
  const plurals = new Intl.PluralRules(locale)

  function t(key: Exclude<Key, Named>): string
  function t<K extends Named>(key: K, values: Values<K>): string
  function t(key: Key, values: Record<string, string | number> = {}) {
    return (messages[key] ?? en[key]).replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = values[name]
      return typeof value === 'number' ? numbers.format(value) : (value ?? '')
    })
  }

  function retryAfter(seconds: number) {
    const form = plurals.select(seconds)
    return t(form === 'one' ? 'errors.retryAfter.one' : 'errors.retryAfter.other', { seconds })
  }

  function dateTime(date: Date, timeZone: string) {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    }).format(date)
  }
  return { t, retryAfter, dateTime }
}

export const { t, retryAfter, dateTime } = createI18n('en', en)

export function accountError(code: unknown) {
  switch (code) {
    case 'invalid_email':
      return t('errors.invalidEmail')
    case 'invalid_password':
      return t('errors.invalidPassword')
    case 'weak_password':
      return t('errors.weakPassword')
    case 'invalid_credentials':
      return t('errors.invalidCredentials')
    default:
      return t('errors.server')
  }
}
