export default defineNuxtConfig({
  compatibilityDate: '2026-12-19',
  telemetry: false,
  ssr: false,
  modules: ['@nuxt/eslint'],
  // ESLint has its configuration at the root of the repository, so the generated patterns start there.
  eslint: { config: { autoInit: false, rootDir: '..' } },
  app: { head: { title: 'duorabbit', htmlAttrs: { lang: 'en' } } },
  typescript: { appTsConfig: { vueCompilerOptions: { strictTemplates: true } } },
  // Go embeds the build from here, so there is no copy step to forget.
  nitro: { output: { publicDir: '../backend/internal/ui/dist/dashboard' } },
})
