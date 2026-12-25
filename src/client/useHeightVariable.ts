import { type RefObject, useLayoutEffect } from 'react'

/** Publishes an element's height as a CSS variable on the page's root while it is mounted, for what stands on top of it. */
export function useHeightVariable(ref: RefObject<HTMLElement | null>, variable: `--${string}`) {
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const root = document.documentElement.style
    const observer = new ResizeObserver(() => root.setProperty(variable, `${element.offsetHeight}px`))
    observer.observe(element)
    return () => {
      observer.disconnect()
      root.removeProperty(variable)
    }
  }, [ref, variable])
}
