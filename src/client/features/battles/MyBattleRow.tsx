import { Link } from '@tanstack/react-router'
import type { ReactNode, Ref } from 'react'
import { cn } from '@/lib/utils'
import { playerOutcome } from '../../../core/standings'
import { RatingChange } from '../../components/RatingChange'
import { HOME_ROW, RowChevron, SideMark, SideNames } from '../home/homeRow'
import type { Battle } from './battle'
import { readerSides, useBattleWhen } from './BattleCard'
import { ResultLetter } from './ResultLetter'

/** One of the reader's own battles on one line, named by who they faced. */
export function MyBattleRow({
  battle,
  viewerId,
  ref,
  children,
}: {
  battle: Battle
  viewerId: string
  ref?: Ref<HTMLElement>
  /** The row's own menu button, in the chevron's place. */
  children?: ReactNode
}) {
  const [ours, theirs] = readerSides(battle, viewerId)
  const { idle, when } = useBattleWhen(battle)
  const outcome = battle.status === 'finished' ? playerOutcome(battle, viewerId) : null
  const change = battle.ratingChanges?.[viewerId]
  const live = battle.status === 'playing' && !idle
  const armies = [...new Set(theirs?.seats.flatMap(({ faction }) => (faction ? [faction.displayName] : [])))].join(', ')
  return (
    <article ref={ref} className="relative">
      <Link
        to="/battles/$token"
        params={{ token: battle.token }}
        data-battle-status={battle.status}
        className={cn(HOME_ROW, children && 'pr-11')}
      >
        {outcome ? (
          <ResultLetter outcome={outcome} />
        ) : (
          <span aria-hidden className="grid size-6 shrink-0 place-items-center">
            <span className={cn('size-2 rounded-full', live ? 'bg-parchment' : 'inset-ring-1 inset-ring-faint')} />
          </span>
        )}
        <span className="min-w-0 flex-1">
          <SideNames side={theirs} className="text-sm leading-tight" />
          <span className="flex items-center gap-1.5 text-xs text-dim">
            <SideMark side={theirs} className="size-3.5" />
            <span className="truncate">
              {battle.status === 'setup' ? (
                <span className="text-discarded">Setting up · </span>
              ) : live ? (
                <span className="text-parchment">Live · Round {battle.round} · </span>
              ) : battle.status === 'playing' ? (
                `Unfinished · Round ${battle.round} · `
              ) : null}
              {battle.settings.manual ? 'Scored by hand · ' : null}
              {armies ? `${armies} · ` : null}
              {when}
            </span>
          </span>
        </span>
        <span className="shrink-0 text-right">
          {battle.status === 'setup' ? (
            <span className="figure block text-base leading-tight text-faint">vs</span>
          ) : (
            <span className="figure block text-base leading-tight whitespace-nowrap">
              {ours?.score ?? 0}–{theirs?.score ?? 0}
            </span>
          )}
          {change === undefined ? null : <RatingChange change={change} />}
        </span>
        {children ? null : <RowChevron />}
      </Link>
      {children}
    </article>
  )
}
