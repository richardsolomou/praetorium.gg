import { useLocation } from '@tanstack/react-router'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { FOLD } from './group'

/** Something the group has going, one line until opened so the battles beneath stay in reach. Going to its hash opens it. */
export function RunningFold({
  hash,
  title,
  detail,
  todo,
  openAtFirst = false,
  children,
}: {
  hash: string
  title: string
  detail: string
  /** What waits on the reader, which shows in place of `detail`. */
  todo?: string | null
  openAtFirst?: boolean
  children: ReactNode
}) {
  // The key tells a second visit to the same hash from the first, so its link opens the line again after it was closed.
  const visit = useLocation({ select: (location) => (location.hash === hash ? (location.state.__TSR_key ?? hash) : null) })
  const [open, setOpen] = useState(openAtFirst)
  const line = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (!visit || !line.current) return
    line.current.open = true
    line.current.scrollIntoView({ block: 'start' })
  }, [visit])
  return (
    <details
      ref={line}
      data-running={hash}
      className="scroll-mt-20 border-b border-edge first:border-t"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className={FOLD}>
        <DisclosureChevron />
        <span className="shrink-0 flex-1 text-sm font-semibold">{title}</span>
        <span className={cn('min-w-0 truncate text-right text-xs', todo ? 'font-semibold text-parchment' : 'text-dim')}>
          {todo ?? detail}
        </span>
      </summary>
      <div className="pt-3 pb-5 max-sm:bleed-px-0">{children}</div>
    </details>
  )
}
