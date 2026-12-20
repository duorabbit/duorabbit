import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import en from './app/shared/en.json'
export default defineNuxtConfig({
  compatibilityDate: '2026-12-19',
  $development: {
    hooks: {
      'pages:extend'(pages) {
        pages.push({
          name: 'components',
          path: '/_components',
          file: fileURLToPath(new URL('./app/ComponentCatalog.vue', import.meta.url)),
        })
      },
    },
  },
  telemetry: false,
  ssr: false,
  vite: { plugins: [tailwindcss()] },
  imports: { scan: false },
  components: false,
  modules: ['@nuxt/eslint'],
  // ESLint has its configuration at the root of the repository, so the generated patterns start there.
  eslint: { config: { autoInit: false, rootDir: '..' } },
  app: { head: { title: en['common.product'], htmlAttrs: { lang: 'en' } } },
  typescript: { appTsConfig: { vueCompilerOptions: { strictTemplates: true } } },
  nitro: {
    // Go embeds the build from here, so there is no copy step to forget.
    output: { publicDir: '../backend/internal/ui/dist/dashboard' },
    // The server of make run. Nitro cuts the key off the address, so the target repeats it; without
    // the last slash /api/ would redirect to itself for ever.
    devProxy: { '/api': 'http://127.0.0.1:8090/api/' },
  },
})
