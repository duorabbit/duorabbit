import { VueQueryPlugin } from '@tanstack/vue-query'
import { createPinia } from 'pinia'
import { createQueryClient } from '~/shared/query'

export default defineNuxtPlugin(({ vueApp }) => {
  vueApp.use(createPinia())
  vueApp.use(VueQueryPlugin, { queryClient: createQueryClient() })
})
