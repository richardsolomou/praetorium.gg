import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

/** Loads as the button approaches the viewport and keeps the button available for keyboard use and retry. */
export function LoadMore({
  loading,
  onLoad,
  auto = true,
  className,
  children,
}: {
  loading: boolean
  onLoad: () => void
  auto?: boolean
  className?: string
  children: ReactNode
}) {
  const [button, setButton] = useState<HTMLButtonElement | null>(null)
  useLoadNear(auto ? button : null, loading, onLoad)
  return (
    <Button ref={setButton} variant="outline" className={className} disabled={loading} onClick={onLoad}>
      {loading ? 'Loading…' : children}
    </Button>
  )
}

/** Calls `onLoad` once `element` comes within reach of the screen, and again after each load while it stays there. */
export function useLoadNear(element: Element | null, loading: boolean, onLoad: () => void) {
  useEffect(() => {
    if (!element || loading) return
    // Moving out of reach and back between two calls comes as two entries, and only the last says where it is now.
    const observer = new IntersectionObserver((entries) => entries.at(-1)?.isIntersecting && onLoad(), { rootMargin: '400px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element, loading, onLoad])
}
