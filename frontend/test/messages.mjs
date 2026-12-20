import { h, render } from 'vue'
import { createI18n, accountError, retryAfter } from '../app/shared/i18n'

const { t } = createI18n('en', {
  'projects.created':
    'In the selected time zone {timeZone}, you have successfully created your new analytics project called {name}.',
})
const output = document.createElement('section')
document.querySelector('main').append(output)
render(
  h('div', [
    h('p', t('projects.created', { name: '<b>$&</b>', timeZone: 'Europe/Kyiv' })),
    h('p', t('account.passwordHint')),
    h('p', accountError('invalid_email')),
    h('p', retryAfter(1)),
    h('p', retryAfter(2)),
  ]),
  output,
)
