import type { ReactNode } from 'react'

/** Names what one colour or mark of a drawn bar stands for. */
export function BarKey({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="flex">
        {mark}
      </span>
      <span>{children}</span>
    </span>
  )
}
