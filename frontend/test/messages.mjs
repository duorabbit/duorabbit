import { h, render } from 'vue'
import { createI18n, accountError, retryAfter } from '../app/shared/i18n'

const { t } = createI18n('en', {
  'projects.created':
    'In the selected time zone {timeZone}, you have successfully created your new analytics project called {name}.',
})
const uk = createI18n('uk', {
  'errors.retryAfter.few': 'Зачекайте {seconds} секунди.',
  'errors.retryAfter.many': 'Зачекайте {seconds} секунд.',
})
const ar = createI18n('ar-EG', {})
const output = document.createElement('section')
document.querySelector('main').append(output)
render(
  h('div', [
    h('p', t('projects.created', { name: '<b>$&</b>', timeZone: 'Europe/Kyiv' })),
    h('p', t('account.passwordHint')),
    h('p', accountError('invalid_email')),
    h('p', retryAfter(1)),
    h('p', retryAfter(2)),
    h('p', uk.retryAfter(22)),
    h('p', uk.retryAfter(11)),
    h('p', uk.retryAfter(21)),
    h('p', ar.formatNumber(128)),
    h('p', ar.formatHour(6)),
  ]),
  output,
)
