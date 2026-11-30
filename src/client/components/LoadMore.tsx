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
  useEffect(() => {
    if (!button || loading || !auto) return
    const observer = new IntersectionObserver(([entry]) => entry?.isIntersecting && onLoad(), { rootMargin: '400px' })
    observer.observe(button)
    return () => observer.disconnect()
  }, [button, loading, auto, onLoad])
  return (
    <Button ref={setButton} variant="outline" className={className} disabled={loading} onClick={onLoad}>
      {loading ? 'Loading…' : children}
    </Button>
  )
}
