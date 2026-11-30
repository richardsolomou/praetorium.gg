import { useEffect, useState } from 'react'

const SCROLL_KEY = 'praetorium.discover-scroll'

export function useDiscoverReloadScroll({
  pending,
  fetching,
  canFetch,
  loadMore,
}: {
  pending: boolean
  fetching: boolean
  canFetch: boolean
  loadMore: () => void
}) {
  const [top, setTop] = useState(0)

  useEffect(() => {
    const href = window.location.href
    let restore: number | undefined
    try {
      const saved = sessionStorage.getItem(SCROLL_KEY)
      sessionStorage.removeItem(SCROLL_KEY)
      const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
      if (saved && navigation?.type === 'reload') {
        const position = JSON.parse(saved) as { href: string; top: number }
        if (position.href === href && Number.isFinite(position.top) && position.top > 0)
          restore = requestAnimationFrame(() => setTop(position.top))
      }
    } catch {
      // A browser can disable tab storage.
    }
    const remember = () => {
      try {
        sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ href, top: window.scrollY }))
      } catch {
        // The page still scrolls normally without tab storage.
      }
    }
    window.addEventListener('pagehide', remember)
    return () => {
      if (restore !== undefined) cancelAnimationFrame(restore)
      window.removeEventListener('pagehide', remember)
    }
  }, [])

  useEffect(() => {
    if (!top) return
    const cancel = () => setTop(0)
    const events = ['pointerdown', 'touchstart', 'wheel', 'keydown'] as const
    for (const event of events) window.addEventListener(event, cancel, { passive: true })
    return () => {
      for (const event of events) window.removeEventListener(event, cancel)
    }
  }, [top])

  useEffect(() => {
    if (!top || pending || fetching) return
    const frame = requestAnimationFrame(() => {
      if (document.documentElement.scrollHeight - window.innerHeight < top && canFetch) {
        loadMore()
        return
      }
      window.scrollTo(0, top)
      setTop(0)
    })
    return () => cancelAnimationFrame(frame)
  }, [top, pending, fetching, canFetch, loadMore])
}
