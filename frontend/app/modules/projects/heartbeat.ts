// Time in milliseconds and vertical displacement relative to the height of the peak.
const shape: [number, number][] = [
  [0, 0],
  [150, -0.15],
  [265, 0],
  [330, 0.19],
  [445, -1],
  [585, 0.53],
  [700, -0.04],
  [775, 0],
  [940, -0.24],
  [1150, 0],
]

function heartbeat(t: number) {
  if (t < 0 || t >= 1150) return 0
  const i = shape.findIndex(([time]) => time > t)
  const start = shape[i - 1]
  const end = shape[i]
  if (!start || !end) return 0
  const [a, y] = start
  const [b, z] = end
  return y + (z - y) * (0.5 - 0.5 * Math.cos((Math.PI * (t - a)) / (b - a)))
}

function draw(canvas: HTMLCanvasElement, now: number, beats: number[], still: boolean) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    scale = devicePixelRatio
  if (!w || !h) return
  if (canvas.width !== Math.round(w * scale) || canvas.height !== Math.round(h * scale)) {
    canvas.width = Math.round(w * scale)
    canvas.height = Math.round(h * scale)
  }
  const c = canvas.getContext('2d')
  if (!c) return
  const ink = getComputedStyle(canvas).color
  c.setTransform(scale, 0, 0, scale, 0, 0)
  c.clearRect(0, 0, w, h)
  const phase = still ? 0 : now * 0.0026
  const breath = (1 - Math.cos(phase)) / 2
  const x = w * (0.735 + 0.038 * Math.sin(phase * 0.57))
  const y = (t: number) => {
    let v = still ? 0 : 0.026 * Math.sin(t * 0.0052) + 0.012 * Math.sin(t * 0.0091)
    for (const at of beats) v += 0.333 * heartbeat(t - at)
    return h * (0.5 + v)
  }
  const tip = y(now),
    power = Math.abs(tip - h / 2) / (h * 0.36)
  c.lineCap = 'round'
  c.lineJoin = 'round'
  c.strokeStyle = ink
  c.globalAlpha = 0.13
  c.lineWidth = 1
  c.beginPath()
  c.moveTo(x + 10, h / 2)
  c.lineTo(w, h / 2)
  c.stroke()
  c.beginPath()
  c.moveTo(x, tip)
  for (let dx = 1; dx <= x + 1; dx++) c.lineTo(x - dx, y(now - (dx * 3350) / w))
  c.lineWidth = 1.55
  c.globalAlpha = 0.94
  c.stroke()
  const r = (w < 160 ? 2.5 : 3.6) + breath * 1.05 + power * 1.7
  function disk(radius: number, color: string | CanvasGradient, opacity: number) {
    if (!c) return
    c.globalAlpha = opacity
    c.fillStyle = color
    c.beginPath()
    c.arc(x, tip, radius, 0, Math.PI * 2)
    c.fill()
  }
  const glow = c.createRadialGradient(x, tip, 0, x, tip, 5 * r)
  glow.addColorStop(0, ink)
  glow.addColorStop(1, 'transparent')
  disk(5 * r, glow, 0.14 + 0.11 * breath + 0.25 * power)
  if (!still) {
    const k = (phase / (2 * Math.PI)) % 1
    c.globalAlpha = 0.36 * (1 - k) ** 2
    c.lineWidth = 1.1
    c.beginPath()
    c.arc(x, tip, r + 22 * k, 0, Math.PI * 2)
    c.stroke()
  }
  disk(r + 1.5, getComputedStyle(document.body).backgroundColor, 0.86)
  disk(r, ink, 1)
}

export function useHeartbeat(
  newest: Ref<string | undefined>,
  active: () => boolean,
  published: Ref<boolean>,
) {
  const graph = useTemplateRef<HTMLElement>('graph')
  const canvas = useTemplateRef<HTMLCanvasElement>('trace')
  const confirmed = ref(false)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const reduceMotion = () => reduced.matches || document.documentElement.dataset.motion === 'on'
  const hidden = ref(document.hidden)
  const visible = computed(() => active() && !hidden.value)
  let frame = 0
  let elapsed = 0
  let previous = 0
  let first: number | undefined
  let beats: number[] = []
  let expansion: Animation | undefined

  async function expand() {
    const element = graph.value
    const from = element?.getBoundingClientRect()
    published.value = true
    await nextTick()
    if (!element?.isConnected || !from || confirmed.value) return
    element.scrollIntoView({ block: 'center', behavior: 'instant' })
    const to = element.getBoundingClientRect()
    const px = (value: number) => String(value) + 'px'
    expansion = element.animate(
      [
        {
          transform: `translate(${px(from.left - to.left)},${px(from.top - to.top)})`,
          width: px(from.width),
          height: px(from.height),
        },
        { transform: 'translate(0,0)', width: px(to.width), height: px(to.height) },
      ],
      { duration: 580, easing: 'cubic-bezier(.22,.78,.21,1)' },
    )
    // Keep layout and drawing on the same clock, including across hidden tabs.
    expansion.pause()
    expansion.currentTime = 0
  }
  function tick() {
    const now = performance.now()
    elapsed += now - previous
    previous = now
    beats = beats.filter((t) => elapsed - t < 5400)
    if (first !== undefined) {
      const progress = elapsed - first - 1000
      if (progress >= 0 && !published.value) void expand()
      if (expansion) expansion.currentTime = progress
      if (progress >= 580) {
        expansion?.cancel()
        first = undefined
        confirmed.value = true
      }
    }
    if (canvas.value) draw(canvas.value, elapsed, beats, false)
    frame = requestAnimationFrame(tick)
  }
  watch(newest, (_, old) => {
    if (!reduceMotion()) beats.push(Math.max(elapsed, (beats.at(-1) ?? -1200) + 1160))
    if (old) return
    if (published.value || reduceMotion()) {
      published.value = true
      confirmed.value = true
    } else {
      first = elapsed
      void nextTick(() => graph.value?.scrollIntoView({ block: 'center', behavior: 'smooth' }))
    }
  })
  function resume() {
    cancelAnimationFrame(frame)
    if (!visible.value) return
    if (reduceMotion()) {
      beats = []
      expansion?.cancel()
      first = undefined
      if (newest.value) published.value = confirmed.value = true
      if (canvas.value) draw(canvas.value, 0, [], true)
      return
    }
    previous = performance.now()
    tick()
  }
  function visibility() {
    hidden.value = document.hidden
  }
  watch(visible, resume)
  const resize = new ResizeObserver(() => {
    if (reduceMotion() && visible.value && canvas.value) draw(canvas.value, 0, [], true)
  })
  onMounted(() => {
    if (canvas.value) resize.observe(canvas.value)
    document.addEventListener('visibilitychange', visibility)
    reduced.addEventListener('change', resume)
    resume()
  })
  onBeforeUnmount(() => {
    resize.disconnect()
    document.removeEventListener('visibilitychange', visibility)
    reduced.removeEventListener('change', resume)
    cancelAnimationFrame(frame)
    expansion?.cancel()
  })
  return { confirmed, visible }
}
