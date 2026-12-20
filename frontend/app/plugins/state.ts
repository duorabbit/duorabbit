import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { createPinia } from 'pinia'

export default defineNuxtPlugin(({ vueApp }) => {
  vueApp.use(createPinia())
  vueApp.use(VueQueryPlugin, { queryClient: new QueryClient() })
})
