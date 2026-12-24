import { useQuery } from '@tanstack/react-query'
import { Calculator } from 'lucide-react'
import { type ReactNode, useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  countedNames,
  DEPLOYMENTS,
  deployments,
  durability,
  type InvulnerableSave,
  type KillScore,
  killScores,
  type MeasuredUnit,
  measuredUnits,
  rosterDefences,
  unitsByMove,
} from '../../../core/rosterStats'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../../components/Dialog'
import { Problem } from '../../components/Problem'
import { gameReferencesQuery, tournamentListComparisonQuery } from '../../queries'
import { countLabel, percentLabel } from '../../text'
import { rosterShelves } from './builder/shelves'
import { RosterStatsHeadline } from './RosterStatsHeadline'
import type { rosterCards } from './RosterUnitShelves'
import { type ReadRoster, useRosterCombatants } from './useRosterReading'
import type { useRosterPrice } from './useRosterPrice'

type StatsRoster = ReadRoster & {
  factionName: string | undefined
  /** The battle size, whose tournament lists the roster is compared with. */
  limit: number
  points: number
  units: ReturnType<typeof useRosterPrice>['units']
  cards: ReturnType<typeof rosterCards>
  /** The transport each pick starts in, by the pick's position; null while the builder still works out which of them fit. */
  embarks: readonly ({ transport: number; name: string } | undefined)[] | null
  drops: number | null
}

/** What a list is made of: its totals beside published tournament lists', then the units behind everything else. */
export function RosterStatsDialog({
  roster,
  onTestTargets,
  onClose,
}: {
  roster: StatsRoster
  onTestTargets: () => void
  onClose: () => void
}) {
  const { rows, data, isError, refetch } = useRosterCombatants(roster)
  // Asked for beside the units rather than after them, so the comparison is usually in as they are drawn.
  useQuery(tournamentListComparisonQuery(roster.catalogueId, roster.limit))
  const names = rows.map(({ name }) => name)
  const units = data ? measuredUnits(names, data) : null
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>List stats</DialogTitle>
          <DialogDescription>Counted from the units as the roster fields them.</DialogDescription>
        </DialogHeader>
        <DialogBody data-roster-stats className="gap-6">
          {units ? (
            <>
              <RosterStatsHeadline
                catalogueId={roster.catalogueId}
                factionName={roster.factionName}
                limit={roster.limit}
                points={roster.points}
                units={units}
              />
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] items-start gap-x-8 gap-y-6 sm:grid-cols-2">
                <div className="space-y-6">
                  <Deployment roster={roster} rows={rows} />
                  <Speed units={units} />
                </div>
                <Defences units={units} />
                <PointsByRole cards={roster.cards} />
                <KillSecondaries units={units} />
              </div>
            </>
          ) : isError ? (
            <div className="space-y-2">
              <Problem>The roster’s datasheets could not be loaded.</Problem>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <output className="space-y-6" aria-label="Loading list stats">
              <Skeleton className="h-72 w-full sm:h-36" />
              <Skeleton className="h-40 w-full" />
            </output>
          )}
        </DialogBody>
        <DialogFooter className="flex-row items-center justify-between">
          <span className="min-w-0 text-sm text-dim">See what the list can kill</span>
          <Button variant="outline" onClick={onTestTargets}>
            <Calculator /> Test targets
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const DEPLOYMENT_LABELS: Record<(typeof DEPLOYMENTS)[number], string> = {
  'deep-strike': 'Deep Strike',
  infiltrators: 'Infiltrators',
  scouts: 'Scouts',
  embarked: 'Starts in a transport',
}

function Deployment({
  roster: { picks, units, embarks, drops },
  rows,
}: {
  roster: StatsRoster
  rows: readonly { name: string; pickIndex: number }[]
}) {
  const priced = new Map(units.map((unit) => [unit.key, unit]))
  const held = deployments(
    picks.map(({ attachedTo }, key) => {
      const unit = priced.get(key)
      return {
        key,
        attachedTo,
        embarkedIn: embarks?.[key]?.transport,
        keywords: unit?.keywords,
        formationOptions: unit?.formationOptions,
        prebattleRules: unit?.prebattleRules,
      }
    }),
  )
  const nameOf = new Map(rows.map(({ name, pickIndex }) => [pickIndex, name]))
  const found = DEPLOYMENTS.filter((way) => held[way].length)
  return (
    <StatsSection
      title="Deployment"
      detail={drops === null ? undefined : countLabel(drops, 'drop')}
      note="Drops are the units you set up one at a time. A unit in a transport goes down with it."
    >
      {found.length ? (
        <Rows>
          {found.map((way) => (
            <StatRow
              key={way}
              label={DEPLOYMENT_LABELS[way]}
              value={countLabel(held[way].length, 'unit')}
              names={held[way].map((key) => {
                const transport = way === 'embarked' ? embarks?.[key] : undefined
                return `${nameOf.get(key)}${transport ? ` in ${transport.name}` : ''}`
              })}
            />
          ))}
        </Rows>
      ) : (
        <p className="text-sm text-dim">
          No unit has Deep Strike, Infiltrators or Scouts{embarks === null ? '' : ', and none starts in a transport'}.
        </p>
      )}
    </StatsSection>
  )
}

function Speed({ units }: { units: readonly MeasuredUnit[] }) {
  const moves = unitsByMove(units)
  return (
    <StatsSection
      title="Move"
      note={
        moves.some(({ inches }) => !inches)
          ? 'A unit goes by its slowest model. A dash is a datasheet that prints no Move, as an Aircraft’s.'
          : 'A unit goes by its slowest model, attached ones included.'
      }
    >
      <Rows>
        {moves.map(({ move, units: names }) => (
          <StatRow key={move} label={move} value={countLabel(names.length, 'unit')} names={names} />
        ))}
      </Rows>
    </StatsSection>
  )
}

function Defences({ units }: { units: readonly MeasuredUnit[] }) {
  const { groups, unread, wounds } = useMemo(() => {
    // A unit whose datasheet can't be read at all is named beside the totals instead.
    const defences = rosterDefences(units.filter(({ snapshot }) => snapshot))
    const spread = durability(defences.units)
    return { groups: spread, unread: defences.unread, wounds: spread.reduce((sum, group) => sum + group.wounds, 0) }
  }, [units])
  return (
    <StatsSection title="Durability" note="The bar is each line’s share of the list’s wounds.">
      <Rows>
        {groups.map(({ key, toughness, save, invulnerable, models, wounds: held, datasheets }) => (
          <StatRow
            key={key}
            label={[`T${toughness}`, `Sv ${save}+`, invulnerableLabel(invulnerable)].filter(Boolean).join(' · ')}
            value={`${countLabel(models, 'model')}, ${countLabel(held, 'wound')}`}
            names={datasheets}
            share={wounds ? held / wounds : 0}
          />
        ))}
      </Rows>
      {unread.length ? <p className="ph-no-capture text-xs text-dim">Not worked out for {countedNames(unread)}.</p> : null}
    </StatsSection>
  )
}

/** The builder's own sections, a leader under its own role whichever unit it joins. */
function PointsByRole({ cards }: { cards: StatsRoster['cards'] }) {
  const shelves = rosterShelves<StatsRoster['cards'][number]>(cards, 'role').map(({ id, plural, entries }) => ({
    id,
    plural,
    points: entries.flat().reduce((sum, { unit }) => sum + unit.points, 0),
    names: entries.flat().map(({ name }) => name),
  }))
  const spent = shelves.reduce((sum, { points }) => sum + points, 0)
  return (
    <StatsSection title="Points by role">
      <Rows>
        {shelves.map(({ id, plural, points, names }) => (
          <StatRow
            key={id}
            label={plural}
            value={`${points} pts${spent ? `, ${percentLabel(points / spent)}` : ''}`}
            names={names}
            share={spent ? points / spent : 0}
          />
        ))}
      </Rows>
    </StatsSection>
  )
}

function KillSecondaries({ units }: { units: readonly MeasuredUnit[] }) {
  const { data, isError } = useQuery(gameReferencesQuery())
  const kills = useMemo(
    () =>
      data
        ? killScores(
            data.secondaries,
            rosterDefences(units).units,
            (card) => data.packs.find((pack) => card.startsWith(`${pack.id}.`))?.fixedSecondaryCap ?? null,
          )
        : null,
    [data, units],
  )
  if (isError) return <Problem>The secondary missions could not be loaded.</Problem>
  if (!kills?.scores.length) return null
  return (
    <StatsSection
      title="VP given up to kill secondaries"
      note="The most a card can score if everything it counts is destroyed: Fixed over the whole battle, Tactical each time it is scored."
    >
      <Rows>
        {kills.scores.map((score) => (
          <StatRow
            key={score.key}
            label={score.name}
            value={[score.fixed === null ? '' : `Fixed ${score.fixed}`, score.tactical === null ? '' : `Tactical ${score.tactical}`]
              .filter(Boolean)
              .join(', ')}
            names={score.targets}
            detail={targetsLabel(score)}
          />
        ))}
      </Rows>
      {kills.uncalculated.length ? (
        <p className="text-xs text-dim">
          Not calculated: {kills.uncalculated.map(({ name }) => name).join(', ')}. The mission data doesn’t record what these cards count.
        </p>
      ) : null}
    </StatsSection>
  )
}

const CHARACTERISTICS = { wounds: 'Wounds', 'starting-strength': 'Starting Strength' } as const
/** "3 models with Wounds 10+". */
const targetsLabel = ({ targets, counts: { entity, characteristic, min } }: KillScore) =>
  `${targets.length ? countLabel(targets.length, entity) : `No ${entity}`} with ${CHARACTERISTICS[characteristic]} ${min}+`

/** "Inv 5+", or "Inv 5+ ranged" where only one kind of attack meets it. */
function invulnerableLabel({ ranged, melee }: InvulnerableSave) {
  if (ranged === melee) return ranged ? `Inv ${ranged}+` : ''
  return [ranged ? `Inv ${ranged}+ ranged` : '', melee ? `Inv ${melee}+ melee` : ''].filter(Boolean).join(', ')
}

function StatsSection({ title, detail, note, children }: { title: string; detail?: string; note?: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-2">
      <div>
        <h3 className="flex items-baseline justify-between gap-3 font-display text-lg leading-tight font-bold text-bone">
          <span>{title}</span>
          {detail ? <span className="readout shrink-0">{detail}</span> : null}
        </h3>
        {note ? <p className="mt-0.5 text-xs text-dim">{note}</p> : null}
      </div>
      {children}
    </section>
  )
}

const Rows = ({ children }: { children: ReactNode }) => (
  <ul className="phone-bleed divide-y divide-edge border-y border-edge">{children}</ul>
)

/** One fact a row: what it is, how much of it, the units it comes from, and its share of the list as a thin bar where it has one. */
function StatRow({
  label,
  value,
  names,
  detail,
  share,
}: {
  label: string
  value: string
  names: readonly string[]
  detail?: string
  share?: number
}) {
  return (
    <li className="bleed-px-0 py-2 text-sm">
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1 font-semibold text-bone">{label}</span>
        <span className="readout shrink-0 text-bone">{value}</span>
      </div>
      {detail ? <p className="text-xs text-dim">{detail}</p> : null}
      {/* A player's own nickname can be among the names, so session replays leave them out. */}
      {names.length ? <p className="ph-no-capture text-xs leading-snug text-dim">{countedNames(names)}</p> : null}
      {share === undefined ? null : (
        <span className="mt-1.5 block h-1 bg-edge" aria-hidden>
          <span className="block h-full bg-info" style={{ width: `${share * 100}%` }} />
        </span>
      )}
    </li>
  )
}
