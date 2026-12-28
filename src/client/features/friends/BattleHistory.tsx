import type { ReactNode } from 'react'
import { useDateFormatting } from '../../dates'
import { BattleCard } from '../battles/BattleCard'
import type { Battle } from '../battles/battle'
import { LoadMore } from '../../components/LoadMore'

/** Something that happened between battles, such as somebody joining. */
export type HistoryNote = { key: string; at: number; content: ReactNode }

type Entry = { key: string; at: number; battle?: Battle; note?: ReactNode }

/**
 * Battles and what happened around them as one run, newest first, under a heading for each month. While older battles are still to
 * load, notes from before the oldest one shown wait with them.
 */
export function BattleHistory({
  battles,
  notes,
  viewerId,
  label,
  empty,
  more,
}: {
  battles: readonly Battle[]
  notes?: readonly HistoryNote[]
  viewerId?: string
  label?: (battle: Battle) => string | undefined
  empty: ReactNode
  more: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
}) {
  const { month } = useDateFormatting()
  const oldest = more.hasNextPage ? (battles.at(-1)?.lastActivity ?? 0) : 0
  const entries: Entry[] = [
    ...battles.map((battle) => ({ key: battle.token, at: battle.lastActivity, battle })),
    ...(notes ?? []).filter((note) => note.at >= oldest).map(({ key, at, content }) => ({ key, at, note: content })),
  ].toSorted((one, other) => other.at - one.at)
  const months: { name: string; entries: Entry[] }[] = []
  for (const entry of entries) {
    const name = month(entry.at)
    if (months.at(-1)?.name === name) months.at(-1)!.entries.push(entry)
    else months.push({ name, entries: [entry] })
  }
  return (
    <section data-battle-history aria-label="Battles together" className="space-y-6">
      {battles.length ? null : <div className="text-sm text-dim">{empty}</div>}
      {months.map(({ name, entries: held }) => (
        <div key={name}>
          <h2 className="eyebrow mb-3 flex items-center gap-3 text-dim after:h-px after:flex-1 after:bg-edge">{name}</h2>
          <ol className="phone-bleed">
            {held.map(({ key, battle, note }) => (
              <li key={key} className={battle ? '-mt-px' : 'bleed-px-2 py-3 text-center text-xs text-faint'}>
                {battle ? <BattleCard battle={battle} viewerId={viewerId} label={label?.(battle)} compact /> : note}
              </li>
            ))}
          </ol>
        </div>
      ))}
      {more.hasNextPage ? (
        <LoadMore loading={more.isFetchingNextPage} onLoad={() => void more.fetchNextPage()}>
          Older battles
        </LoadMore>
      ) : null}
    </section>
  )
}
