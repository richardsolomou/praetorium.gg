import { type ReactNode, useState } from 'react'
import { useDateFormatting } from '../../dates'
import { ABANDONED_AFTER, underWay, type Battle } from '../battles/battle'
import { BattleRow, LiveCard } from './BattleRow'
import { LoadMore } from '../../components/LoadMore'

/** Something played besides single battles, such as a round robin that ended. */
export type HistoryNote = {
  key: string
  at: number
  content: ReactNode
  /** A link names it, so it shows without waiting for the battles around it. */
  named?: boolean
}

type Entry = { key: string; at: number; battle?: Battle; note?: ReactNode }

/**
 * Battles still being played lead, with whatever else is `running` under them; the rest follow newest first under a heading for each
 * month. While older battles are still to load, notes from before the oldest one shown wait with them.
 */
export function BattleHistory({
  battles,
  notes,
  running,
  viewerId,
  label,
  empty,
  more,
}: {
  battles: readonly Battle[]
  notes?: readonly HistoryNote[]
  running?: ReactNode
  viewerId?: string
  label?: (battle: Battle) => string | undefined
  empty: ReactNode
  more: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown }
}) {
  const { month } = useDateFormatting()
  const [since] = useState(() => Date.now() - ABANDONED_AFTER)
  const live = battles.filter((battle) => underWay(battle, since))
  const past = battles.filter((battle) => !live.includes(battle))
  const oldest = more.hasNextPage ? (past.at(-1)?.lastActivity ?? 0) : 0
  const entries: Entry[] = [
    ...past.map((battle) => ({ key: battle.token, at: battle.lastActivity, battle })),
    ...(notes ?? []).filter((note) => note.named || note.at >= oldest).map(({ key, at, content }) => ({ key, at, note: content })),
  ].toSorted((one, other) => other.at - one.at)
  const months: { name: string; entries: Entry[] }[] = []
  for (const entry of entries) {
    const name = month(entry.at)
    if (months.at(-1)?.name === name) months.at(-1)!.entries.push(entry)
    else months.push({ name, entries: [entry] })
  }
  return (
    <section data-battle-history aria-label="Battles together" className="space-y-6">
      {live.length || running ? (
        <div data-running-now className="space-y-2">
          {live.length ? (
            <ul className="space-y-2">
              {live.map((battle) => (
                <li key={battle.token}>
                  <LiveCard battle={battle} viewerId={viewerId} detail={label?.(battle)} armies />
                </li>
              ))}
            </ul>
          ) : null}
          {running ? <div className="part divide-y divide-edge overflow-hidden">{running}</div> : null}
        </div>
      ) : null}
      {battles.length || running ? null : <div className="text-sm text-dim">{empty}</div>}
      {months.map(({ name, entries: held }) => (
        <div key={name}>
          <h2 className="mb-2 text-xs font-bold text-dim">{name}</h2>
          <ol className="phone-bleed divide-y divide-edge border-y border-edge">
            {held.map(({ key, battle, note }) => (
              <li key={key} className={battle ? undefined : 'bleed-px-2 py-3 text-center text-xs text-faint'}>
                {battle ? <BattleRow battle={battle} viewerId={viewerId} label={label?.(battle)} /> : note}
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
