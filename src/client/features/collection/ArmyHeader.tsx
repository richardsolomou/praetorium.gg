import { Skeleton } from '@/components/ui/skeleton'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { DisclosureChevron } from '../../components/DisclosureChevron'
import { ShelfLine } from './ShelfLine'

type Totals = { owned: number; built: number; painted: number }

/** An army only suggested carries no totals, since every one would read zero. */
export function ArmyHeader({
  name,
  faction,
  detail,
  totals,
  pending = false,
  fold,
}: {
  name: string
  faction?: FactionPresentation
  /** Absent for an army only suggested. */
  detail?: string
  totals: (Totals & { wanted?: number }) | { wanted?: number }
  pending?: boolean
  /** Makes the whole header the toggle for what the army lists under it. */
  fold?: { open: boolean; onOpenChange: (open: boolean) => void }
}) {
  return (
    <header className="relative space-y-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-[1_1_12rem] items-center gap-3">
          {fold ? <DisclosureChevron open={fold.open} className="-mr-1.5 -ml-0.5" /> : null}
          {faction ? <FactionMark faction={faction} size="md" /> : null}
          <div className="min-w-0">
            <h2 className="rubric break-words text-bone">
              {fold ? (
                <button
                  type="button"
                  aria-expanded={fold.open}
                  className="text-left after:absolute after:inset-0"
                  onClick={() => fold.onOpenChange(!fold.open)}
                >
                  {name}
                </button>
              ) : (
                name
              )}
            </h2>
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
