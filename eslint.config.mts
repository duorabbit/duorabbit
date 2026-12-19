import tseslint from 'typescript-eslint'
import withNuxt from './frontend/.nuxt/eslint.config.mjs'

const files = ['**/*.{ts,mts,vue}']

export default withNuxt(
  // Only the rules: the parsers stay those of Nuxt, which also read Vue.
  ...tseslint.configs.strictTypeChecked.map(({ rules = {} }) => ({ files, rules })),
  { files, languageOptions: { parserOptions: { projectService: true } } },
  // Oxfmt closes <br /> and <img />, and the rule forbids that.
  { files: ['**/*.vue'], rules: { 'vue/html-self-closing': 'off' } },
)
