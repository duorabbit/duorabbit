import type { components } from '~/contract.gen'

export type Project = components['schemas']['Project']

export function isProject(project: Project | null | undefined): project is Project {
  return (
    typeof project?.id === 'string' &&
    typeof project.name === 'string' &&
    typeof project.description === 'string' &&
    typeof project.time_zone === 'string' &&
    Array.isArray(project.allowed_domains) &&
    project.allowed_domains.every((domain: unknown) => typeof domain === 'string')
  )
}
