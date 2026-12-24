import type { Project } from './project'

export const quickAccessLimit = 5

type Order = { custom: boolean; pins: string[]; manual: string[] }
const key = 'projectOrder'
const initial: Order = { custom: false, pins: [], manual: [] }
const saved = shallowRef(initial)
let memoryOnly = false

export function clearProjectOrder() {
  save(initial)
}

function save(order: Order) {
  saved.value = order
  try {
    if (order === initial) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(order))
  } catch {
    // A readable value may belong to the previous session.
    memoryOnly = true
  }
}

function read() {
  if (!memoryOnly) {
    try {
      return localStorage.getItem(key)
    } catch {
      memoryOnly = true
    }
  }
  return JSON.stringify(saved.value)
}

function identifiers(value: unknown): string[] {
  const items: unknown[] = Array.isArray(value) ? value : []
  return items.filter((item) => typeof item === 'string')
}

function decode(raw: string | null): Order {
  if (!raw) return initial
  try {
    const order: unknown = JSON.parse(raw)
    if (!order || typeof order !== 'object') return initial
    return {
      custom: 'custom' in order && order.custom === true,
      pins: 'pins' in order ? identifiers(order.pins) : [],
      manual: 'manual' in order ? identifiers(order.manual) : [],
    }
  } catch {
    return initial
  }
}

export function useProjectOrder(
  active: Ref<Project[] | undefined>,
  opening: Ref<string[]>,
  readRecent: () => string[],
) {
  const sites = computed(() => new Map(active.value?.map((site) => [site.id, site])))
  const current = computed(() => {
    const { custom, pins, manual } = saved.value
    const available = (ids: string[]) => [...new Set(ids)].filter((id) => sites.value.has(id))
    return {
      custom,
      pins: available(pins).slice(0, quickAccessLimit),
      manual: custom || manual.length ? available([...manual, ...sites.value.keys()]) : [],
    }
  })
  let requested = read()
  saved.value = decode(requested)
  function begin() {
    requested = read()
  }
  function reconcile() {
    const raw = read()
    saved.value = decode(raw)
    // A newer order can contain a project created after this request started.
    if (raw && raw === requested && JSON.stringify(current.value) !== raw) save(current.value)
  }
  function sync(event: StorageEvent) {
    if (memoryOnly || event.key !== key) return
    // A queued event can describe an older write than the one in storage.
    const previous = saved.value
    saved.value = decode(read())
    if (previous.custom && !saved.value.custom) opening.value = readRecent()
  }
  // Re-selecting Recent can leave the stored order byte-for-byte unchanged.
  // Signal only the refresh. Each tab reads its own current session's data.
  const refresh = new BroadcastChannel('duorabbit-recent')
  refresh.onmessage = () => {
    if (!memoryOnly && !decode(read()).custom) opening.value = readRecent()
  }
  window.addEventListener('storage', sync)
  onUnmounted(() => {
    refresh.close()
    window.removeEventListener('storage', sync)
  })
  function ordered(visits: string[]) {
    const { pins, custom, manual } = current.value
    return [...new Set([...pins, ...(custom ? manual : visits), ...sites.value.keys()])].flatMap(
      (id) => sites.value.get(id) ?? [],
    )
  }
  function mode(custom: boolean) {
    if (!custom) opening.value = readRecent()
    const manual =
      custom && !current.value.manual.length
        ? [...new Set([...opening.value, ...sites.value.keys()])].filter((id) =>
            sites.value.has(id),
          )
        : current.value.manual
    save({ ...current.value, custom, manual })
    if (!custom && !memoryOnly) refresh.postMessage(null)
  }
  function pin(id: string) {
    const { pins } = current.value
    if (!pins.includes(id) && pins.length >= quickAccessLimit) return
    save({
      ...current.value,
      pins: pins.includes(id) ? pins.filter((item) => item !== id) : [...pins, id],
    })
  }
  function move(id: string, step: number) {
    const { pins, manual } = current.value
    const pinned = pins.includes(id)
    const list = pinned ? [...pins] : [...manual]
    // Swap only visible neighbors, keeping pinned sites in their manual slots.
    const group = pinned ? list : list.filter((item) => !pins.includes(item))
    const neighbor = group[group.indexOf(id) + step]
    if (!neighbor) return
    const target = list.indexOf(neighbor)
    list[list.indexOf(id)] = neighbor
    list[target] = id
    save({ ...current.value, [pinned ? 'pins' : 'manual']: list })
  }
  const order = computed(() => ({
    limit: quickAccessLimit,
    custom: current.value.custom,
    pins: current.value.pins,
    mode,
    pin,
    move,
  }))
  return { ordered, order, begin, reconcile }
}
