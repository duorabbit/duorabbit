import { createApp, h, ref } from 'vue'
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query'
import { useProjects } from '../app/modules/projects/queries'

const List = {
  setup() {
    const { active, trash } = useProjects()
    return () => [
      h('output', active.value?.[0]?.name ?? 'Loading'),
      h('aside', trash.value?.[0]?.name),
    ]
  },
}

const open = ref(true)
createApp({
  render: () => [
    h('button', { onClick: () => (open.value = !open.value) }, open.value ? 'Close' : 'Open'),
    open.value && h(List),
  ],
})
  .use(VueQueryPlugin, { queryClient: new QueryClient() })
  .mount('main')
