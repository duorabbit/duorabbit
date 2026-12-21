import type { Locator } from '@playwright/test'

export async function watchZoneMotion(zone: Locator) {
  const counter = await zone.evaluateHandle((button) => {
    const fades = { count: 0 }
    button.addEventListener('animationstart', (event) => {
      if (!(event.target instanceof Element)) return
      for (const animation of event.target.getAnimations()) {
        const effect = animation.effect
        if (
          effect instanceof KeyframeEffect &&
          effect.getKeyframes().some((frame) => Number(frame.opacity) < 1)
        )
          fades.count++
      }
    })
    return fades
  })
  return () =>
    counter.evaluate(async (fades) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return fades.count
    })
}
