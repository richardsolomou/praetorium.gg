import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { RemovedUnitView, UnitMarkView } from './variantCompare'

const BAR = {
  added: 'border-l-achieved bg-achieved/10',
  changed: 'border-l-info bg-info/10',
  removed: 'border-l-destructive bg-destructive/10',
}
const TAG = { added: 'bg-achieved text-void', changed: 'bg-info text-void', removed: 'bg-destructive text-void' }
const TAG_NAME = { added: 'Added', changed: 'Changed', removed: 'Removed' }

function Tag({ mark }: { mark: keyof typeof TAG }) {
  return <span className={cn('rounded-sm px-1.5 text-3xs font-bold', TAG[mark])}>{TAG_NAME[mark]}</span>
}

/** A roster card marked against the list it is compared with: its bar, its tag, and a changed loadout's old and new values. */
export function MarkedUnit({ mark, children }: { mark: UnitMarkView | undefined; children: ReactNode }) {
  if (!mark) return children
  return (
    <div data-unit-mark={mark.mark} className={cn('rounded-md border-l-3 pl-1', BAR[mark.mark])}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-2 pt-1.5 text-xs">
        <Tag mark={mark.mark} />
        {mark.mark === 'changed'
          ? mark.parts.map((part) => (
              <span key={`${part.was}>${part.now}`}>
                {part.was ? <s className="text-destructive">{part.was}</s> : <span className="text-faint">none</span>}
                <span className="text-faint"> → </span>
                {part.now ? <span className="text-achieved">{part.now}</span> : <span className="text-faint">none</span>}
              </span>
            ))
          : null}
      </div>
      {children}
    </div>
  )
}

/** A unit only the list it is compared with has, struck through on the shelf it sat on. */
export function RemovedUnit({ unit }: { unit: RemovedUnitView }) {
  return (
    <div data-unit-mark="removed" className={cn('flex justify-between gap-3 rounded-md border-l-3 px-3 py-2', BAR.removed)}>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="font-semibold text-bone line-through opacity-75">{unit.name}</span>
          <Tag mark="removed" />
        </span>
        <span className="block text-xs text-dim line-through opacity-75">{unit.line}</span>
      </span>
      <span className="readout shrink-0 text-bone line-through opacity-75">{unit.points}</span>
    </div>
  )
}
