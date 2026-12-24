import { useEffect, useRef, useState } from 'react'

/** The rows near the screen without their controls yet, each with what draws them. */
const near = new Map<Element, () => void>()
const drawers = new WeakMap<Element, () => void>()
let observer: IntersectionObserver | undefined
let drawing = false

/** One row at a time, so neither a tap nor a scroll waits for more than one, and a row flung past is never drawn. */
function drawNext() {
  if (drawing || !near.size) return
  drawing = true
  setTimeout(() => {
    drawing = false
    const [next] = near
    if (next) {
      near.delete(next[0])
      next[1]()
    }
    drawNext()
  })
}

/** How far a row is above or below the screen; zero on it. */
const offScreen = ({ boundingClientRect: { top, bottom } }: IntersectionObserverEntry) => Math.max(0, top - window.innerHeight, -bottom)

/**
 * Whether a list's row draws its controls yet: at once for the `first` ones, and for the rest once they come within a
 * screen or so of view, which is before a scroll, a tab stop or a screen reader gets there.
 */
export function useDrawnControls<Row extends Element>(first: boolean) {
  const row = useRef<Row>(null)
  const [drawn, setDrawn] = useState(first)
  useEffect(() => {
    const element = row.current
    if (drawn || !element) return
    observer ??= new IntersectionObserver(
      (entries) => {
        // After a jump many arrive together, so those on the screen go first.
        for (const { isIntersecting, target } of entries.toSorted((a, b) => offScreen(a) - offScreen(b)))
          if (isIntersecting) near.set(target, drawers.get(target)!)
          else near.delete(target)
        drawNext()
      },
      { rootMargin: '1200px 0px' },
    )
    drawers.set(element, () => setDrawn(true))
    observer.observe(element)
    return () => {
      observer?.unobserve(element)
      near.delete(element)
    }
  }, [drawn])
  return [row, drawn] as const
}
