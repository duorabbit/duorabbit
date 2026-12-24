import en from './en.json'

export const parameters = {
  'projects.days': ['count'],
  'projects.hours': ['count'],
  'projects.minutes': ['count'],
  'settings.themePair': ['light', 'dark'],
  'settings.pair': ['labels', 'numbers'],
  'shell.pinnedName': ['name'],
  'shell.pinned': ['count', 'limit'],
  'shell.pin': ['name'],
  'shell.unpin': ['name'],
  'shell.up': ['name'],
  'shell.down': ['name'],
  'shell.soon': ['report'],
  'errors.retryAfter.one': ['seconds'],
  'errors.retryAfter.other': ['seconds'],
  'projects.zoneOffset': ['offset'],
  'projects.hostCount': ['count'],
  'projects.removeHost': ['host'],
  'projects.lastView': ['age'],
  'projects.scriptLabel': ['name'],
  'projects.created': ['name', 'timeZone'],
} as const

type Key = keyof typeof en
type Named = keyof typeof parameters
type Values<K extends Named> = Record<(typeof parameters)[K][number], string | number>

type Catalog = Partial<Record<Key | `errors.retryAfter.${Intl.LDMLPluralRule}`, string>>
const englishPlurals = new Intl.PluralRules('en')

export function createI18n(locale: string, messages: Catalog) {
  const numbers = new Intl.NumberFormat(locale)
  const plurals = new Intl.PluralRules(locale)

  function t(key: Exclude<Key, Named>): string
  function t<K extends Named>(key: K, values: Values<K>): string
  function t(key: Key, values: Record<string, string | number> = {}) {
    return format(messages[key] ?? en[key], values)
  }

  function formatNumber(value: number) {
    return numbers.format(value)
  }

  function format(message: string, values: Record<string, string | number>) {
    return message.replace(/\{(\w+)\}/g, (_, name: string) => {
      const value = values[name]
      return typeof value === 'number' ? formatNumber(value) : (value ?? '')
    })
  }

  function retryAfter(seconds: number) {
    const translated = messages[`errors.retryAfter.${plurals.select(seconds)}`]
    const fallback =
      englishPlurals.select(seconds) === 'one'
        ? en['errors.retryAfter.one']
        : en['errors.retryAfter.other']
    return format(translated ?? fallback, { seconds })
  }

  const days = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
  function dateRangeParts(start: number, end: number) {
    return days.formatRangeToParts(start, end)
  }
  const percentages = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
  function formatPercent(value: number) {
    return percentages.format(value)
  }

  const hours = new Intl.DateTimeFormat(locale, {
    hour: '2-digit',
    hourCycle: 'h23',
    timeZone: 'UTC',
  })
  function formatHour(value: number) {
    return hours.format(Date.UTC(2000, 0, 1, value))
  }

  function dateTime(date: Date, timeZone: string) {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone,
    }).format(date)
  }
  const relative = new Intl.RelativeTimeFormat(locale)
  function timeAgo(ms: number) {
    const minutes = Math.floor(ms / 60000)
    if (!minutes) return t('projects.justNow')
    if (minutes < 60) return relative.format(-minutes, 'minute')
    if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour')
    return relative.format(-Math.floor(minutes / 1440), 'day')
  }

  function preciseTime(value: string, timeZone: string) {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone,
    }).format(new Date(value))
  }
  return {
    timeAgo,
    preciseTime,
    t,
    retryAfter,
    dateTime,
    formatNumber,
    formatHour,
    dateRangeParts,
    formatPercent,
  }
}

export const {
  timeAgo,
  preciseTime,
  t,
  retryAfter,
  dateTime,
  formatNumber,
  formatHour,
  dateRangeParts,
  formatPercent,
} = createI18n('en', en)

export function accountError(code: unknown) {
  switch (code) {
    case 'invalid_email':
      return t('errors.invalidEmail')
    case 'same_password':
      return t('errors.samePassword')
    case 'wrong_password':
      return t('errors.wrongPassword')
    case 'too_many_attempts':
      return t('errors.tooManyAttempts')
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
