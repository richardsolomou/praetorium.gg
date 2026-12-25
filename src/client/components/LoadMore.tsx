import { type ReactNode, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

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

export function useLoadNear(element: Element | null, loading: boolean, onLoad: () => void) {
  useEffect(() => {
    if (!element || loading) return
    // Leaving and re-entering between two calls arrives as two entries, and only the last says where it is now.
    const observer = new IntersectionObserver((entries) => entries.at(-1)?.isIntersecting && onLoad(), { rootMargin: '400px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [element, loading, onLoad])
}
