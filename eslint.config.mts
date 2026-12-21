import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript'
import { importX } from 'eslint-plugin-import-x'
import vueParser from 'vue-eslint-parser'
import tseslint from 'typescript-eslint'
import withNuxt from './frontend/.nuxt/eslint.config.mjs'

const files = ['**/*.{ts,mts,vue}']

const modules = ['account', 'projects', 'settings', 'shell'].map((name) => 'modules/' + name)

export default withNuxt(
  {
    files: ['frontend/app/**/*.{ts,vue}'],
    plugins: { 'import-x': importX },
    settings: {
      'import-x/resolver-next': [
        createTypeScriptImportResolver({
          project: 'frontend/.nuxt/tsconfig.app.json',
          extensions: ['.ts', '.vue', '.json', '.js'],
        }),
      ],
      'import-x/extensions': ['.ts', '.vue'],
      'import-x/parsers-next': [
        { parser: tseslint.parser, extensions: ['.ts'] },
        { parser: vueParser, extensions: ['.vue'] },
      ],
    },
    rules: {
      'import-x/no-cycle': 'error',
      'import-x/no-restricted-paths': [
        'error',
        {
          basePath: 'frontend/app',
          zones: [
            { target: '**/*.vue', from: ['shared/api.ts', 'shared/query.ts'] },
            { target: 'shared', from: ['modules', 'pages', 'layouts', 'plugins', 'app.vue'] },
            { target: 'modules', from: ['pages', 'layouts', 'plugins', 'app.vue'] },
            ...modules.flatMap((from) => [
              { target: '**/*.vue', from: [from + '/requests.ts', from + '/keys.ts'] },
              { target: ['pages', 'layouts', 'plugins', 'app.vue'], from, except: ['index.ts'] },
              { target: modules.filter((other) => other !== from), from },
            ]),
          ],
        },
      ],
    },
  },
  {
    files: ['frontend/app/**/*.vue'],
    rules: { 'no-restricted-imports': ['error', 'openapi-fetch', '@tanstack/vue-query'] },
  },
  // Only the rules: the parsers stay those of Nuxt, which also read Vue.
  ...tseslint.configs.strictTypeChecked.map(({ rules = {} }) => ({ files, rules })),
  { files, languageOptions: { parserOptions: { projectService: true } } },
  {
    files,
    rules: {
      // The preset leaves this to the compiler, which only hints at it in an editor.
      'no-unreachable': 'error',
      // The base rule sees #name alone, this one private too.
      'no-unused-private-class-members': 'off',
      '@typescript-eslint/no-unused-private-class-members': 'error',
    },
  },
  // Oxfmt closes <br /> and <img />, and the rule forbids that.
  { files: ['**/*.vue'], rules: { 'vue/html-self-closing': 'off' } },
)
