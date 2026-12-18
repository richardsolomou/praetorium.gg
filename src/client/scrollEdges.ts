import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

type Axis = 'x' | 'y'

function edgeMask(axis: Axis, start: boolean, end: boolean, fade: string) {
  if (!start && !end) return undefined
  const opening = start ? `transparent 0, black ${fade}` : 'black 0'
  const closing = end ? `black calc(100% - ${fade}), transparent 100%` : 'black 100%'
  return `linear-gradient(to ${axis === 'x' ? 'right' : 'bottom'}, ${opening}, ${closing})`
}

function scrollEdges(axis: Axis, node: HTMLElement, current: { start: boolean; end: boolean }) {
  const [offset, size, total] =
    axis === 'x' ? [node.scrollLeft, node.clientWidth, node.scrollWidth] : [node.scrollTop, node.clientHeight, node.scrollHeight]
  const start = offset > 1
  const end = Math.ceil(offset + size) < total
  return current.start === start && current.end === end ? current : { start, end }
}

/**
 * Fades whichever end of a scroller still holds content, so a list that has more
 * to show says so rather than ending in a hard clip mid-word. A scroller whose
 * items have gaps between them needs a fade taller than a gap, or a cut that lands
 * in one fades nothing.
 */
export function useScrollEdges<T extends HTMLElement>(axis: Axis, fade = '1.25rem') {
  const ref = useRef<T>(null)
  const [edges, setEdges] = useState({ start: false, end: false })
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const remeasure = () => setEdges((current) => scrollEdges(axis, node, current))
    node.addEventListener('scroll', remeasure, { passive: true })
    // Content decides the overflow as much as the viewport does, and some items sit in `display: contents` wrappers
    // with no box of their own, so every element inside is observed rather than measured on each render, which would
    // lay out the whole scroller on every keystroke.
    const observer = new ResizeObserver(remeasure)
    const observeItems = () => {
      observer.disconnect()
      observer.observe(node)
      for (const item of node.querySelectorAll('*')) observer.observe(item)
    }
    observeItems()
    const items = new MutationObserver(observeItems)
    items.observe(node, { childList: true, subtree: true })
    return () => {
      node.removeEventListener('scroll', remeasure)
      observer.disconnect()
      items.disconnect()
    }
  }, [axis])
  const mask = edgeMask(axis, edges.start, edges.end, fade)
  return { ref, style: mask ? ({ maskImage: mask, WebkitMaskImage: mask } satisfies CSSProperties) : undefined }
}
