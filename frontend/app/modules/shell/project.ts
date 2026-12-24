export type SidebarProject = {
  id: string
  name: string
  has_picture: boolean
  allowed_domains: string[]
}

export type ProjectOrder = {
  limit: number
  custom: boolean
  pins: string[]
  mode(custom: boolean): void
  pin(id: string): void
  move(id: string, step: -1 | 1): void
}
