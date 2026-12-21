import type { Project } from './project'

const key = 'lastProject'

export function rememberProject(id?: string) {
  try {
    if (id) localStorage.setItem(key, id)
    else localStorage.removeItem(key)
  } catch {
    // The URL still identifies this tab's project when storage is blocked.
  }
}

export function landingProject(active: Project[]) {
  if (active.length === 1) return active[0]
  try {
    const id = localStorage.getItem(key)
    const project = active.find((project) => project.id === id)
    if (!project && id) rememberProject()
    return project
  } catch {
    return undefined
  }
}

export function clearProjectSelection() {
  rememberProject()
}
