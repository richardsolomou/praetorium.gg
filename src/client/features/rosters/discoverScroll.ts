import { type RefObject, useEffect, useState } from 'react'
import { ROSTER_DISCOVERY_PAGE_SIZE } from '../../../core/rosterDiscovery'

const SCROLL_KEY = 'praetorium.discover-scroll'
type ScrollPosition = { href: string; top: number; row?: { key: string; index: number } }

export function useDiscoverReloadScroll({
  container,
  rows,
  pending,
  fetching,
  canFetch,
  loadMore,
}: {
  container: RefObject<HTMLElement | null>
  rows: readonly { key: string }[]
  pending: boolean
  fetching: boolean
  canFetch: boolean
  loadMore: () => void
}) {
  const [position, setPosition] = useState<ScrollPosition | null>(null)
  const anchor = position?.row
  const index = anchor ? rows.findIndex(({ key }) => key === anchor.key) : -1
  const restoreIndex = index >= 0 ? index : undefined

  useEffect(() => {
    const restore = requestAnimationFrame(() => {
      try {
        const saved = sessionStorage.getItem(SCROLL_KEY)
        sessionStorage.removeItem(SCROLL_KEY)
        const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
        if (saved && navigation?.type === 'reload') {
          const savedPosition = JSON.parse(saved) as ScrollPosition
          if (savedPosition.href === window.location.href && Number.isFinite(savedPosition.top) && savedPosition.top > 0)
            setPosition(savedPosition)
        }
      } catch {
        // A browser can disable tab storage.
      }
    })
    const remember = () => {
      try {
        const currentPosition: ScrollPosition = { href: window.location.href, top: window.scrollY }
        for (const element of container.current?.querySelectorAll<HTMLElement>('[data-roster-row]') ?? []) {
          const { top, bottom } = element.getBoundingClientRect()
          if (top <= window.innerHeight / 2 && bottom > window.innerHeight / 2) {
            currentPosition.row = { key: element.dataset.rosterRow!, index: Number(element.dataset.index) }
            break
          }
        }
        sessionStorage.setItem(SCROLL_KEY, JSON.stringify(currentPosition))
      } catch {
        // The page still scrolls normally without tab storage.
      }
    }
    window.addEventListener('pagehide', remember)
    return () => {
      cancelAnimationFrame(restore)
      window.removeEventListener('pagehide', remember)
    }
  }, [container])

  useEffect(() => {
    if (!position) return
    const cancel = () => setPosition(null)
    const events = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const
    for (const event of events) window.addEventListener(event, cancel, { passive: true })
    return () => {
      for (const event of events) window.removeEventListener(event, cancel)
    }
  }, [position])

  useEffect(() => {
    if (!position || restoreIndex !== undefined || pending || fetching) return
    const frame = requestAnimationFrame(() => {
      const shorterThanSaved = anchor
        ? rows.length < anchor.index + ROSTER_DISCOVERY_PAGE_SIZE
        : document.documentElement.scrollHeight - window.innerHeight < position.top
      if (shorterThanSaved && canFetch) {
        loadMore()
        return
      }
      window.scrollTo(0, position.top)
      setPosition(null)
    })
    return () => cancelAnimationFrame(frame)
  }, [position, restoreIndex, anchor, rows.length, pending, fetching, canFetch, loadMore])

  return { restoreIndex, finishRestore: () => setPosition(null) }
}
