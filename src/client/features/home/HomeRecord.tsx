import { Link } from '@tanstack/react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { ServiceRecord } from '../../../core/serviceRecord'
import type { BattleOutcome } from '../../../core/standings'
import { battleOutcomeStage } from '../../battleStage'
import { FactionMark, type FactionPresentation } from '../../components/FactionMark'
import { countLabel } from '../../text'
import { ResultLetter } from '../battles/BattleLines'
import type { ReactNode } from 'react'
import { Flame, TrendingDown, TrendingUp } from 'lucide-react'

/** The player's record as their profile counts it, and their overall leaderboard place if they have one. */
export type HomeRecordData = {
  record: Pick<ServiceRecord, 'battles' | 'won' | 'lost' | 'drawn' | 'rate' | 'currentStreak'>
  rank: { place: number; of: number } | null
}

/** What the player's latest finished games say beside the record: how they went, newest first, the army in most of them, and how far they moved the player's rating. */
export type HomeForm = {
  outcomes: readonly BattleOutcome[]
  main: { faction: FactionPresentation; battles: number } | null
  /** Null until a game has moved the rating, which a streak then stands in for. */
  rating: { change: number; games: number } | null
}

/**
 * The player's standing inside the greeting band, as the same facts a profile opens with: their record, win rate,
 * how their rating moved, their place, their latest results and the army they bring most.
 *
 * The facts sit straight on the band between hairlines, a cell each, two to a row on a phone and one row from `lg`.
 * Each fact opens where it is broken down. A skeleton of the same height holds the
 * part while the record is folded, so the band does not jump when it arrives.
 */
export function HomeRecord({
  userId,
  data,
  form,
  className,
}: {
  userId: string
  data: HomeRecordData | undefined
  form: HomeForm
  className?: string
}) {
  if (!data) return <Skeleton className={cn('h-69 rounded-none sm:h-46.5 lg:h-24', className)} aria-label="Loading your record" />
  const { record, rank } = data
  if (!record.battles) {
    return <p className={cn('text-sm text-dim', className)}>Your record starts with your first finished battle.</p>
  }
  const { rating, main } = form
  const profile = { to: '/users/$userId', params: { userId }, className: FACT } as const
  const leaderboard = { to: '/leaderboard', search: { faction: undefined }, className: FACT } as const
  return (
    <section
      aria-label="Your record"
      data-home-record
      className={cn('phone-bleed overflow-hidden border-y border-edge max-sm:border-b-0', className)}
    >
      {/* Every cell draws its own right and bottom hairline; the negative margin clips the outer ones, whatever the cell count. */}
      <div className="-mr-px -mb-px grid grid-cols-2 sm:grid-cols-3 lg:flex">
        <Link {...profile}>
          <Fact label="Record">
            <span className="text-achieved">{record.won}</span>
            <span className="text-faint">–</span>
            <span className="text-dim">{record.drawn}</span>
            <span className="text-faint">–</span>
            <span className="text-rust">{record.lost}</span>
          </Fact>
          <RecordBar won={record.won} drawn={record.drawn} lost={record.lost} />
        </Link>
        <Link {...profile}>
          <Fact label="Won">
            {Math.round(record.rate * 100)}
            <span className="text-[0.6em] text-dim">%</span>
          </Fact>
          <RateBar rate={record.rate} />
        </Link>
        {rating ? (
          <Link {...leaderboard}>
            <Fact label="Rating" after={`in ${countLabel(rating.games, 'game')}`}>
              <span
                className={cn(
                  'inline-flex items-center gap-1',
                  rating.change > 0 ? 'text-achieved' : rating.change < 0 ? 'text-rust' : 'text-dim',
                )}
              >
                {rating.change > 0 ? (
                  <TrendingUp aria-hidden className="size-4" />
                ) : rating.change < 0 ? (
                  <TrendingDown aria-hidden className="size-4" />
                ) : null}
                {rating.change > 0 ? '+' : rating.change < 0 ? '−' : ''}
                {Math.abs(rating.change)}
              </span>
            </Fact>
          </Link>
        ) : record.currentStreak ? (
          <Link {...profile}>
            <Fact label="Streak" after="wins in a row">
              <span className="inline-flex items-center gap-1">
                <Flame aria-hidden className="size-4 text-achieved" />
                {record.currentStreak}
              </span>
            </Fact>
          </Link>
        ) : null}
        <Link {...leaderboard}>
          {rank ? (
            <Fact label="Leaderboard" after={`of ${rank.of}`}>
              <span className="text-[0.6em] text-dim">#</span>
              {rank.place}
            </Fact>
          ) : (
            <Fact label="Leaderboard">
              <span className="text-dim">Unranked</span>
            </Fact>
          )}
        </Link>
        {form.outcomes.length ? (
          <span className={CELL}>
            <span className="eyebrow">Form</span>
            <span
              className="flex h-8 items-center gap-1"
              aria-label={`Latest results: ${form.outcomes.map((outcome) => battleOutcomeStage(outcome).name).join(', ')}`}
            >
              {form.outcomes.map((outcome, index) => (
                // oxlint-disable-next-line react/no-array-index-key -- A form guide's slots are positions: the newest result is always first.
                <ResultLetter key={index} outcome={outcome} />
              ))}
            </span>
          </span>
        ) : null}
        {main ? (
          <span className={cn(CELL, 'lg:flex-[1.6_1_auto]')}>
            <span className="eyebrow">Plays most</span>
            <span className="flex h-8 min-w-0 items-center gap-2 font-display text-base font-bold text-bone">
              <FactionMark faction={main.faction} size="sm" />
              <span className="truncate">{main.faction.displayName}</span>
              <span className="text-sm font-semibold text-faint">{main.battles}</span>
            </span>
          </span>
        ) : null}
      </div>
    </section>
  )
}

/**
 * A cell of the part: its own right and bottom hairline, sharing the row's width from `lg`. Two to a row on a phone,
 * where the part runs to the screen's edges, so a row's outer side of each cell takes the bleed as its padding to put its text on the gutter.
 */
const CELL =
  'flex min-w-0 flex-col gap-0.5 border-r border-b border-edge px-3 py-3.5 max-sm:odd:pl-(--phone-bleed) max-sm:even:pr-(--phone-bleed) sm:px-4 lg:flex-auto'
const FACT = cn(CELL, 'transition-colors hover:bg-raised/60')

/** One labelled figure in the part, with a faint qualifier after it. */
function Fact({ label, after, children }: { label: string; after?: string; children: ReactNode }) {
  return (
    <>
      <span className="eyebrow">{label}</span>
      <span className="flex h-8 items-baseline gap-1.5 whitespace-nowrap">
        <span className="figure self-center text-xl leading-none text-bone sm:text-2xl">{children}</span>
        {after ? <span className="self-center text-sm text-faint">{after}</span> : null}
      </span>
    </>
  )
}

/** The record as a split bar: won, drawn and lost in their colours, each by its share of the games. */
function RecordBar({ won, drawn, lost }: { won: number; drawn: number; lost: number }) {
  return (
    <span aria-hidden className="flex h-1 gap-0.5 overflow-hidden rounded-full">
      {won ? <span className="bg-achieved" style={{ flexGrow: won }} /> : null}
      {drawn ? <span className="bg-runner-hi" style={{ flexGrow: drawn }} /> : null}
      {lost ? <span className="bg-rust" style={{ flexGrow: lost }} /> : null}
    </span>
  )
}

/** The win rate as a filled share of a hairline track. */
function RateBar({ rate }: { rate: number }) {
  return (
    <span aria-hidden className="h-1 overflow-hidden rounded-full bg-edge">
      <span className="block h-full rounded-full bg-achieved" style={{ width: `${Math.round(rate * 100)}%` }} />
    </span>
  )
}
