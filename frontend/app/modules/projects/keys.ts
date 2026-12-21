export const projectKeys = {
  all: ['projects'] as const,
  list: () => [...projectKeys.all, 'list'] as const,
  pictures: ['projects', 'picture'] as const,
  picture: (id: string) => [...projectKeys.pictures, id] as const,
  detail: (id: string) => [...projectKeys.all, 'detail', id] as const,
}
