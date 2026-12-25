// The keyboard can cover the bottom of the layout without resizing the document.
export function useFormViewport(form: Readonly<Ref<HTMLFormElement | null>>) {
  watchPostEffect((onCleanup) => {
    const element = form.value
    const viewport = window.visualViewport
    if (!element || !viewport) return
    const reveal = () => {
      const focused = document.activeElement
      if (!focused || !element.contains(focused) || viewport.height >= window.innerHeight) return
      const rect = focused.getBoundingClientRect()
      const overlap = rect.bottom + 8 - viewport.offsetTop - viewport.height
      const above = rect.top - viewport.offsetTop - 8
      if (overlap > 0 || above < 0)
        window.scrollBy({ top: overlap > 0 ? overlap : above, behavior: 'instant' })
    }
    const resize = () => {
      const covered = Math.max(0, window.innerHeight - viewport.height)
      element.style.paddingBottom = covered ? String(covered) + 'px' : ''
      reveal()
    }
    resize()
    viewport.addEventListener('resize', resize)
    element.addEventListener('focusin', reveal)
    onCleanup(() => {
      viewport.removeEventListener('resize', resize)
      element.removeEventListener('focusin', reveal)
    })
  })
}
