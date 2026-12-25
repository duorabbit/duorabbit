import { onWatcherCleanup } from 'vue'

interface Viewport {
  top: number
  height: number
  covered: number
}

// Call inside the effect that owns the visible element.
export function useVisualViewport(
  update: (viewport: Viewport | null, event: 'resize' | 'scroll') => void,
) {
  const viewport = window.visualViewport
  if (!viewport) {
    update(null, 'resize')
    return
  }
  const measure = (event: 'resize' | 'scroll') => {
    const { offsetTop: top, height } = viewport
    update({ top, height, covered: Math.max(0, window.innerHeight - height - top) }, event)
  }
  const resize = () => {
    measure('resize')
  }
  const scroll = () => {
    measure('scroll')
  }
  resize()
  viewport.addEventListener('resize', resize)
  viewport.addEventListener('scroll', scroll)
  onWatcherCleanup(() => {
    viewport.removeEventListener('resize', resize)
    viewport.removeEventListener('scroll', scroll)
  })
}
