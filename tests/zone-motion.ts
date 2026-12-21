import type { Locator } from '@playwright/test'

export async function watchZoneMotion(zone: Locator) {
  const durations = await zone.evaluateHandle((button) => {
    const fades: number[] = []
    button.addEventListener('animationstart', (event) => {
      if (!(event.target instanceof Element)) return
      for (const animation of event.target.getAnimations()) {
        const effect = animation.effect
        if (
          effect instanceof KeyframeEffect &&
          effect.getKeyframes().some((frame) => Number(frame.opacity) < 1)
        )
          fades.push(Number(effect.getTiming().duration))
      }
    })
    return fades
  })
  return () =>
    durations.evaluate(async (values) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      return values
    })
}
