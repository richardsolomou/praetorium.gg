import { type RefObject, useLayoutEffect } from 'react'

/** On the page's root, for what stands on top of the element. */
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
