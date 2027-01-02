import { type RefObject, useCallback } from 'react'

type Axis = 'x' | 'y' | 'both'
type Edges = { start: boolean; end: boolean }

function gradient(side: 'right' | 'bottom', { start, end }: Edges, fade: string) {
  const opening = start ? `transparent 0, black ${fade}` : 'black 0'
  const closing = end ? `black calc(100% - ${fade}), transparent 100%` : 'black 100%'
  return `linear-gradient(to ${side}, ${opening}, ${closing})`
}

const cutEdges = (offset: number, size: number, total: number, farOnly: boolean): Edges => ({
  start: !farOnly && offset > 1,
  end: Math.ceil(offset + size) < total,
})

function maskOf(node: HTMLElement, axis: Axis, fade: string, farOnly: boolean) {
  const masks: string[] = []
  const add = (side: 'right' | 'bottom', edges: Edges) => {
    if (edges.start || edges.end) masks.push(gradient(side, edges, fade))
  }
  if (axis !== 'y') add('right', cutEdges(node.scrollLeft, node.clientWidth, node.scrollWidth, farOnly))
  if (axis !== 'x') add('bottom', cutEdges(node.scrollTop, node.clientHeight, node.scrollHeight, farOnly))
  return masks.join(', ')
}

/** What decides the overflow: the children, or what a `display: contents` child holds, as that has no box to observe. */
function boxes(node: Element): Element[] {
  return Array.from(node.children).flatMap((child) => (getComputedStyle(child).display === 'contents' ? boxes(child) : [child]))
}

/**
 * A ref that fades the edges of a scroller where more is out of view. Made once, outside a component. It writes the
 * mask itself, so scrolling redraws nothing. The mask takes the scroller's background with it, so a popup scrolls
 * inside its frame rather than being the scroller.
 *
 * For items with gaps between them, `fade` must be larger than a gap, or a cut that lands in one fades nothing.
 * `farOnly` leaves the start alone, where a heading or a column sticks to it.
 */
export function scrollFade(axis: Axis, { fade = '2.5rem', farOnly = false }: { fade?: string; farOnly?: boolean } = {}) {
  return (node: HTMLElement | null) => {
    if (!node) return
    let drawn = ''
    const remeasure = () => {
      const mask = maskOf(node, axis, fade, farOnly)
      if (mask === drawn) return
      drawn = mask
      node.style.maskImage = mask
      node.style.maskComposite = mask ? 'intersect' : ''
    }
    // `styles.css` leaves the mask out of print, and keeps what the keyboard reaches clear of it.
    node.dataset.scrollFade = axis
    node.style.setProperty('--scroll-fade', fade)
    node.addEventListener('scroll', remeasure, { passive: true })
    const observer = new ResizeObserver(remeasure)
    // Observing reports every box once after the next layout, which measures the change without forcing one.
    const observeBoxes = () => {
      observer.disconnect()
      observer.observe(node)
      for (const box of boxes(node)) observer.observe(box)
    }
    observeBoxes()
    const contents = new MutationObserver(observeBoxes)
    contents.observe(node, { childList: true, characterData: true, subtree: true })
    return () => {
      node.removeEventListener('scroll', remeasure)
      observer.disconnect()
      contents.disconnect()
    }
  }
}

export const fadeX = scrollFade('x')
export const fadeY = scrollFade('y')
/** Under a heading that sticks to the top. */
export const fadeBottom = scrollFade('y', { farOnly: true })

/**
 * How far a virtual list keeps the row the keyboard reaches from a faded edge, in pixels: the fade and the list's own
 * padding. Its virtualizer works out the offset itself, so the scroll padding in `styles.css` doesn't reach it.
 */
export const virtualFadePadding = () =>
  typeof document === 'undefined' ? 0 : Math.ceil(2.75 * parseFloat(getComputedStyle(document.documentElement).fontSize))

/** The fade for a scroller whose component also reads its element. */
export function useScrollFade<T extends HTMLElement>(fade: ReturnType<typeof scrollFade>, ownRef: RefObject<T | null>) {
  return useCallback(
    (node: T | null) => {
      ownRef.current = node
      const stop = fade(node)
      return () => {
        ownRef.current = null
        stop?.()
      }
    },
    [fade, ownRef],
  )
}
