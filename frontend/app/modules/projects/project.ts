import type { components } from '~/contract.gen'

export type Project = components['schemas']['Project']

export function isProject(project: Project | null | undefined): project is Project {
  return (
    typeof project?.id === 'string' &&
    typeof project.has_picture === 'boolean' &&
    (project.delete_at === undefined ||
      (typeof project.delete_at === 'string' && Number.isFinite(Date.parse(project.delete_at)))) &&
    typeof project.name === 'string' &&
    typeof project.description === 'string' &&
    typeof project.time_zone === 'string' &&
    Array.isArray(project.allowed_domains) &&
    project.allowed_domains.every((domain: unknown) => typeof domain === 'string')
  )
}

export interface GeneralControls {
  validate(): { name: string; description: string } | undefined
  reject(field: 'name' | 'description'): Promise<void>
}
export interface TrackingControls {
  validDomains: boolean
  validate(): boolean
  reject(code: 'invalid_time_zone' | 'invalid_domain' | 'too_many_domains'): void
}
