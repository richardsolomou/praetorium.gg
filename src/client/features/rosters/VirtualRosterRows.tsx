import { type ReactNode, useRef } from 'react'
import { cn } from '@/lib/utils'
import { useWindowRows } from '../../components/useVirtualRows'

export function VirtualRosterRows<T>({
  rows,
  rowKey,
  children,
  wrap,
}: {
  rows: readonly T[]
  rowKey: (row: T) => string
  children: (row: T) => ReactNode
  wrap?: (rows: readonly T[], content: ReactNode) => ReactNode
}) {
  const container = useRef<HTMLDivElement>(null)
  const { items, totalSize, virtualizer } = useWindowRows({
    list: container,
    count: rows.length,
    estimateSize: () => 136,
    getItemKey: (index) => rowKey(rows[index]!),
    initialRect: { width: 1024, height: 900 },
    overscan: 6,
  })
  const content = (
    <div ref={container} className="relative w-full border-y border-edge" style={{ height: totalSize }}>
      {items.map((item) => (
        <div
          key={item.key}
          data-index={item.index}
          ref={virtualizer.measureElement}
          className={cn('absolute top-0 left-0 w-full border-edge', item.index && 'border-t')}
          style={{ transform: `translateY(${item.start - virtualizer.options.scrollMargin}px)` }}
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
