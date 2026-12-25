import { useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { COMPARED_LISTS_MIN, type ListSpread, type Placing, placingAmong } from '../../../core/listComparison'
import { countedNames, type MeasuredUnit, ROSTER_FIGURES, type RosterFigure, rosterFigures } from '../../../core/rosterStats'
import { type QueryData, tournamentListComparisonQuery } from '../../queries'
import { countLabel } from '../../text'

type Comparison = QueryData<typeof tournamentListComparisonQuery>

const FIGURE_LABELS: Record<RosterFigure, string> = {
  units: 'Units',
  models: 'Models',
  wounds: 'Wounds',
  objectiveControl: 'Objective control',
}
/** Where a figure sits among the lists, in words that say how many and never whether that is good. */
const placingWords = (placing: Placing, figure: RosterFigure) => {
  if (placing === 'middle') return 'In the middle half'
  const [low, high] = figure === 'objectiveControl' ? ['Lower', 'Higher'] : ['Fewer', 'More']
  return `${placing.startsWith('below') ? low : high} than ${placing.endsWith('all') ? 'every list' : 'most'}`
}
/** A roster with more of its points than this unspent has lower totals than a full list for that reason alone. */
const UNSPENT_SHARE = 0.05

/** The roster's totals, each beside where published tournament lists of its faction and battle size sit once those are read. */
export function RosterStatsHeadline({
  catalogueId,
  factionName,
  limit,
  points,
  units,
}: {
  catalogueId: string
  factionName: string | undefined
  /** The battle size, whose lists it is compared with. */
  limit: number
  points: number
  units: readonly MeasuredUnit[]
}) {
  const { data, isError, refetch } = useQuery(tournamentListComparisonQuery(catalogueId, limit))
  const figures = rosterFigures(units)
  const spreads = data?.spreads
  const reading = !isError && (data === undefined || Boolean(data?.waiting))
  const uncounted = ROSTER_FIGURES.map((figure) => figures[figure].uncounted).toSorted((left, right) => right.length - left.length)[0]!
  return (
    <section className="space-y-3" aria-label="Totals">
      {spreads || reading ? (
        <dl className="phone-bleed grid grid-cols-[minmax(0,1fr)] border-b border-edge max-sm:-mt-2 max-sm:divide-y max-sm:divide-edge sm:grid-cols-2 sm:gap-x-8">
          {ROSTER_FIGURES.map((figure) => {
            const { total, uncounted: missing } = figures[figure]
            return (
              <div
                key={figure}
                data-figure={figure}
                className="grid min-h-17 grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-x-3 bleed-px-0 py-2 sm:[&:nth-child(n+3)]:border-t sm:[&:nth-child(n+3)]:border-edge"
              >
                <div>
                  <dt className="eyebrow">{FIGURE_LABELS[figure]}</dt>
                  <dd className="figure text-2xl leading-tight text-bone">{total}</dd>
                </div>
                {missing.length ? (
                  <dd className="text-xs text-dim">Not compared</dd>
                ) : spreads ? (
                  <dd className="min-w-0">
                    <Placed figure={figure} value={total} spread={spreads[figure]} />
                  </dd>
                ) : (
                  <dd aria-hidden className="space-y-2">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-1 w-full" />
                  </dd>
                )}
              </div>
            )
          })}
        </dl>
      ) : (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-edge bg-edge sm:grid-cols-4">
          {ROSTER_FIGURES.map((figure) => (
            <div key={figure} data-figure={figure} className="bg-sunken px-3 py-2">
              <dt className="eyebrow">{FIGURE_LABELS[figure]}</dt>
              <dd className="figure text-2xl leading-tight text-bone">{figures[figure].total}</dd>
            </div>
          ))}
        </dl>
      )}
      {uncounted.length ? (
        <p className="ph-no-capture text-sm text-discarded">
          Datasheets that could not be read in full, so every figure but the units leaves them out: {countedNames(uncounted)}.
        </p>
      ) : null}
      {spreads || reading ? (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-dim">
          <Key mark={<span className="h-1 w-5 bg-info" />}>Middle half of the lists</Key>
          <Key mark={<span className="h-3 w-0.5 bg-bone" />}>Your roster</Key>
        </p>
      ) : null}
      {/* Two lines are held on a phone, so the sections below stay put as the comparison comes in. */}
      <output className="block text-xs text-dim max-sm:min-h-[2lh]" aria-live="polite">
        <ComparisonNote data={data} isError={isError} lists={`${factionName ?? 'this faction'} at ${limit} pts`} />
        {isError ? (
          <Button variant="link" size="sm" className="ml-1 h-auto px-0 text-info" onClick={() => void refetch()}>
            Try again
          </Button>
        ) : null}
        {(spreads || reading) && limit - points > limit * UNSPENT_SHARE ? (
          <span className="mt-1 block text-bone">
            Your roster has {limit - points} pts left to spend, so its totals sit lower than a full list’s.
          </span>
        ) : null}
      </output>
    </section>
  )
}

function Key({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <span aria-hidden className="flex">
        {mark}
      </span>
      <span>{children}</span>
    </span>
  )
}

/** What the figures are compared with, or why they are compared with nothing. */
function ComparisonNote({ data, isError, lists }: { data: Comparison | undefined; isError: boolean; lists: string }) {
  if (isError) return <span>Tournament lists could not be loaded, so nothing is compared.</span>
  if (data === undefined) return <span>Reading tournament lists to compare with…</span>
  if (data === null) return <span>Tournament lists are still being checked, so nothing is compared yet.</span>
  if (data.waiting)
    return (
      <span>
        Measuring {countLabel(data.lists, 'tournament list')} to compare with, {data.lists - data.waiting} done…
      </span>
    )
  if (data.spreads)
    return (
      <span>
        From {data.lists} published top finishes for {lists}, legal today. They show what was taken, not a target.
      </span>
    )
  return data.lists ? (
    <span>
      Not compared: only {countLabel(data.lists, 'published top finish', 'published top finishes')} for {lists}{' '}
      {data.lists === 1 ? 'is' : 'are'} legal today, and {COMPARED_LISTS_MIN} are needed to show a spread.
    </span>
  ) : (
    <span>Not compared: no published top finish for {lists} is legal today.</span>
  )
}

/** A figure's place in words, with the lists' whole spread as a line, its middle half filled and the roster marked on it. */
function Placed({ figure, value, spread }: { figure: RosterFigure; value: number; spread: ListSpread }) {
  const [from, to] = [Math.min(spread.min, value), Math.max(spread.max, value)]
  const at = (point: number) => (to === from ? 50 : ((point - from) / (to - from)) * 100)
  return (
    <>
      <span className="flex items-baseline justify-between gap-2">
        <span className="text-sm leading-snug font-semibold text-bone">{placingWords(placingAmong(value, spread), figure)}</span>
        <span className="readout shrink-0 text-xs text-info">
          <span className="sr-only">Middle half of the lists: </span>
          {spread.low === spread.high ? spread.low : `${spread.low}–${spread.high}`}
        </span>
      </span>
      {/* Inset by half the mark, so one at either end stays whole. */}
      <span aria-hidden className="relative mx-px mt-2 mb-1.5 block h-1 bg-edge">
        <span
          className="absolute inset-y-0 min-w-1 bg-info"
          style={{ left: `${at(spread.low)}%`, width: `${at(spread.high) - at(spread.low)}%` }}
        />
        <span className="absolute -inset-y-1 w-0.5 -translate-x-1/2 bg-bone ring-2 ring-popover" style={{ left: `${at(value)}%` }} />
      </span>
    </>
  )
}
