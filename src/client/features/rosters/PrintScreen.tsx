import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { fadeY } from '../../scrollEdges'

/** Stands in for a page to print until everything it prints has arrived. */
export function PrintPreparing({
  failed,
  problem,
  preparing,
  onRetry,
  onClose,
}: {
  failed: boolean
  problem: string
  preparing: string
  onRetry: () => void
  onClose: () => void
}) {
  return (
    <div className="space-y-3 p-4" data-print-hide>
      <p role={failed ? 'alert' : 'status'}>{failed ? problem : preparing}</p>
      {failed ? (
        <Button variant="outline" onClick={onRetry}>
          Retry
        </Button>
      ) : null}
      <Button variant="outline" onClick={onClose}>
        Return to roster
      </Button>
    </div>
  )
}

export function PrintScreen({
  print,
  ready,
  onClose,
  children,
}: {
  print: string
  ready: boolean
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div ref={fadeY} className="min-h-0 flex-1 overflow-y-auto" data-roster-print-screen>
      <div className="flex gap-2 p-3" data-print-hide>
        <Button variant="outline" onClick={onClose}>
          Return to roster
        </Button>
        <Button disabled={!ready} onClick={() => window.print()}>
          {print}
        </Button>
      </div>
      {children}
    </div>
  )
}
