import tseslint from 'typescript-eslint'
import withNuxt from './frontend/.nuxt/eslint.config.mjs'

const files = ['**/*.{ts,mts,vue}']

export default withNuxt(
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
