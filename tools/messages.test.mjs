import { expect, test } from 'bun:test'
import en from '../frontend/app/shared/en.json'
import { checkCatalog, checkTemplate } from './messages.mjs'
import { retryAfter, accountError, createI18n } from '../frontend/app/shared/i18n.ts'

test('the English catalog rejects empty messages', () => {
  expect(() => checkCatalog({ ...en, 'common.retry': '  ' })).toThrow('common.retry')
})

test('retry messages require both forms and the seconds parameter', () => {
  const missing = { ...en }
  delete missing['errors.retryAfter.one']
  expect(() => checkCatalog(missing)).toThrow('errors.retryAfter.one')
  expect(() => checkCatalog({ ...en, 'errors.retryAfter.other': 'Wait {minutes}.' })).toThrow(
    'seconds',
  )
})

for (const markup of [
  '<p>Retry</p>',
  '<button aria-label="Retry" />',
  '<input placeholder="Email" />',
  '<p>{{ "Retry" }}</p>',
  `<img :alt="ok ? 'Yes' : 'No'" />`,
]) {
  test('rejects literal text in ' + markup, () => {
    expect(() => checkTemplate('<template>' + markup + '</template>')).toThrow('catalog')
  })
}

test('retry time uses English plurals and numbers', () => {
  expect(retryAfter(1)).toBe('Too many attempts. Try again in 1 second.')
  expect(retryAfter(1234)).toBe('Too many attempts. Try again in 1,234 seconds.')
})

test('unknown responses never surface technical details', () => {
  expect(accountError('invalid_email')).toBe('Enter a valid email address.')
  expect(accountError('constructor')).toBe('The server could not complete the request.')
  expect(accountError({ message: 'trace' })).toBe('The server could not complete the request.')
})

test('date and time respect the project zone', () => {
  const { dateTime } = createI18n('en', {})
  expect(dateTime(new Date('2026-01-01T00:00:00Z'), 'America/New_York')).toMatch(
    /Dec 31, 2025.*7:00/,
  )
})

test('catalog messages cannot contain markup', () => {
  expect(() => checkCatalog({ ...en, 'common.retry': '<b>Again</b>' })).toThrow('common.retry')
})

test('translations can reorder parameters and omit messages', () => {
  const { t } = createI18n('en', { 'projects.created': '{timeZone} is the time zone for {name}.' })
  expect(t('projects.created', { name: '<b>$&</b>', timeZone: 'Europe/Kyiv' })).toBe(
    'Europe/Kyiv is the time zone for <b>$&</b>.',
  )
  expect(t('common.retry')).toBe('Try again')
})
