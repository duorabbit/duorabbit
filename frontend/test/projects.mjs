import { createApp, h, ref } from 'vue'
import { VueQueryPlugin } from '@tanstack/vue-query'
import { createQueryClient } from '../app/shared/query'
import { useProjects } from '../app/modules/projects/queries'

const List = {
  setup() {
    const { data } = useProjects()
    return () => h('output', data.value?.[0]?.name ?? 'Loading')
  },
}

const open = ref(true)
createApp({
  render: () => [
    h('button', { onClick: () => (open.value = !open.value) }, open.value ? 'Close' : 'Open'),
    open.value && h(List),
  ],
})
  .use(VueQueryPlugin, { queryClient: createQueryClient() })
  .mount('main')
