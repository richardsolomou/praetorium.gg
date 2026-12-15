import { Skeleton } from '@/components/ui/skeleton'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { ShelfLine } from './ShelfLine'

type Totals = { owned: number; built: number; painted: number }

/**
 * An army's heading on a shelf; owned models get their shelf line as the heading’s rule. An army the player only wants from
 * or is only suggested has no shelf line, and one only suggested carries no totals, since every one would read zero.
 */
export function ArmyHeader({
  name,
  faction,
  detail,
  totals,
  pending = false,
}: {
  name: string
  faction?: FactionPresentation
  /** What the army holds, such as "2 datasheets"; absent for an army only suggested. */
  detail?: string
  totals: (Totals & { wanted?: number }) | { wanted?: number }
  pending?: boolean
}) {
  return (
    <header className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_12rem] items-center gap-3">
          {faction ? <FactionMark faction={faction} size="md" /> : null}
          <div className="min-w-0">
            <h2 className="rubric break-words text-bone">{name}</h2>
            {detail ? <p className="mt-0.5 text-xs text-dim">{detail}</p> : null}
          </div>
        </div>
        <dl className="flex flex-wrap gap-x-4 gap-y-1">
          {Object.entries(totals).map(([label, value]) => (
            <div key={label} className="flex items-baseline gap-x-1.5">
              <dt className="text-xs text-dim capitalize">{label}</dt>
              <dd data-collection-total={label} className="figure text-lg text-bone">
                {pending ? <Skeleton className="h-6 w-8" aria-label={`Loading ${label}`} /> : value}
              </dd>
            </div>
          ))}
        </dl>
      </div>
      {'owned' in totals ? (
        pending ? (
          <div className="h-px bg-edge" />
        ) : (
          <ShelfLine owned={totals.owned} built={totals.built} painted={totals.painted} />
        )
      ) : null}
    </header>
  )
}
