import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useWindowRows } from '../../components/useVirtualRows'

const ROW_HEIGHT = 136

/**
 * Heights when their list was last left, at one screen width: Back restores the scroll, so rows above must be laid out
 * as they were rather than at `ROW_HEIGHT`.
 */
const left = { width: 0, heights: new Map<string, number>() }

export function VirtualRosterRows<T>({
  rows,
  rowKey,
  children,
  wrap,
  restoreIndex,
  onRestored,
}: {
  rows: readonly T[]
  rowKey: (row: T) => string
  children: (row: T) => ReactNode
  wrap?: (rows: readonly T[], content: ReactNode) => ReactNode
  restoreIndex?: number
  onRestored?: () => void
}) {
  const container = useRef<HTMLDivElement>(null)
  const [heights] = useState(() => new Map(typeof window !== 'undefined' && left.width === window.innerWidth ? left.heights : []))
  const { items, totalSize, virtualizer } = useWindowRows({
    list: container,
    count: rows.length,
    estimateSize: (index) => heights.get(rowKey(rows[index]!)) ?? ROW_HEIGHT,
    getItemKey: (index) => rowKey(rows[index]!),
    initialRect: { width: 1024, height: 900 },
    overscan: 6,
  })
  useLayoutEffect(
    () => () => {
      if (left.width !== window.innerWidth) left.heights.clear()
      left.width = window.innerWidth
      for (const { key, size } of virtualizer.takeSnapshot()) left.heights.set(String(key), size)
    },
    [virtualizer],
  )
  const margin = virtualizer.options.scrollMargin
  const before = Math.max(0, (items[0]?.start ?? margin) - margin)
  const after = Math.max(0, totalSize - ((items.at(-1)?.end ?? margin) - margin))
  useEffect(() => {
    if (restoreIndex === undefined) return
    const frame = requestAnimationFrame(() => {
      virtualizer.scrollToIndex(restoreIndex, { align: 'center' })
      onRestored?.()
    })
    return () => cancelAnimationFrame(frame)
  }, [restoreIndex, onRestored, virtualizer])
  const content = (
    // On a phone the stack runs to the screen's edges, each card's text on the gutter; its width then follows the bleed.
    <div ref={container} className="phone-bleed w-full max-sm:w-auto" style={{ paddingBlockStart: before, paddingBlockEnd: after }}>
      {items.map((item) => (
        <div
          key={item.key}
          data-index={item.index}
          data-roster-row={item.key}
          ref={virtualizer.measureElement}
          // The row is a flow root so the card's margin stays inside it, and the height the virtualizer measures is the height it takes.
          className={cn(item.index && 'flow-root [&>*]:-mt-px')}
        >
          {children(rows[item.index]!)}
        </div>
      ))}
    </div>
  )
  return wrap
    ? wrap(
        items.map((item) => rows[item.index]!),
        content,
      )
    : content
}
