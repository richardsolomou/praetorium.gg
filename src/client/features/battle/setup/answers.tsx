import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { FIXED_SECONDARIES } from '../../../../core/battle'
import { attachedUnitList } from '../../../../core/attachedUnits'
import { fixedHandShort, missionCardsReady, NO_UNITS, type Side, unitless } from '../../../sides'
import { countLabel } from '../../../text'
import { prebattleCounts } from './PrebattleUnits'

/** One side's answer to a step: what it is, then what it means. Inline throughout, since the side switch is a button. */
function Answer({ value, detail, tone }: { value: ReactNode; detail?: ReactNode; tone?: 'needed' | 'quiet' }) {
  return (
    <>
      <span
        className={cn(
          'block font-semibold break-words',
          tone === 'needed' ? 'text-bone' : tone === 'quiet' ? 'font-normal text-dim normal-case' : undefined,
        )}
      >
        {value}
      </span>
      {detail ? <span className="block text-xs text-dim">{detail}</span> : null}
    </>
  )
}

/**
 * Where a side stands on its Force Disposition while setup lists primaries by matchup: it still owes its own choice,
 * it has chosen and waits on its opponent's, or neither side owes one.
 */
export type DispositionWait = 'choose' | 'waiting' | null

/**
 * Each side's {@link DispositionWait}, read from all sides at the table. Only a side that has a disposition waits on its
 * opponent's: a text-only list plays none, so its primary never comes from a matchup and there is nothing to wait for.
 */
export function dispositionWaits(table: readonly Pick<Side, 'index' | 'disposition' | 'dispositionChoices'>[]) {
  const undecided = table.filter((side) => side.dispositionChoices.length > 1 && !side.disposition)
  return (side: Pick<Side, 'index' | 'disposition'>): DispositionWait =>
    undecided.some((candidate) => candidate.index === side.index) ? 'choose' : undecided.length && side.disposition ? 'waiting' : null
}

export function MissionAnswer({
  side,
  dispositionWait,
  nameDisposition,
  onRead,
  picking = false,
}: {
  side: Side
  dispositionWait: DispositionWait
  /** The side picks its primary from a pack that gives them by Detachment, as Combat Patrol, so no disposition sets it. */
  picking?: boolean
  nameDisposition: (id: string | null | undefined) => { id: string; name: string } | null
  /** Opens the mission's card, where the pack prints one. */
  onRead?: () => void
}) {
  const disposition = picking ? undefined : nameDisposition(side.disposition)?.name
  if (!side.mission && picking) return <Answer value="Pick a primary" tone="needed" />
  if (picking && dispositionWait === 'choose') return <Answer value="Choose a disposition" tone="needed" />
  if (!side.mission) {
    if (dispositionWait === 'choose') return <Answer value="Choose a disposition" tone="needed" />
    // The side has its disposition; its primary is listed against the opponent's, still to come.
    if (dispositionWait === 'waiting') return <Answer value="Waiting on opponent" detail={disposition} tone="quiet" />
    return <Answer value="No mission yet" detail={disposition} tone="quiet" />
  }
  const name = onRead ? (
    <button
      type="button"
      aria-label={`Read card for ${side.mission.name}`}
      className="cursor-pointer text-inherit underline decoration-dotted underline-offset-4 hover:text-bone"
      onClick={onRead}
    >
      {side.mission.name}
    </button>
  ) : (
    side.mission.name
  )
  return <Answer value={name} detail={disposition} />
}

export function SecondariesAnswer({ side, ready }: { side: Side; ready: boolean }) {
  if (!ready) return <Answer value="After the armies" tone="quiet" />
  if (side.secondaryMode === 'fixed')
    return fixedHandShort(side) ? (
      <Answer value="Fixed" detail={`${side.secondaries.length} of ${FIXED_SECONDARIES} chosen`} tone="needed" />
    ) : (
      <Answer value="Fixed" detail={side.secondaries.map((card) => card.name).join(' · ')} />
    )
  return <Answer value="Tactical" detail={missionCardsReady(side) ? 'Drawn as the battle runs' : 'Dealing the deck'} />
}

/** A side with nothing to place: armies fielded without units never will have any. */
const noUnits = (side: Side) => (side.armies.length && side.armies.every(unitless) ? NO_UNITS : 'No units yet')

export function ReservesAnswer({ side }: { side: Side }) {
  const units = side.armies.flatMap((army) => attachedUnitList(army.units))
  if (!units.length) return <Answer value={noUnits(side)} tone="quiet" />
  const held = units.filter((unit) => unit.host.formation !== 'battlefield').length
  return (
    <Answer
      value={held ? `${held} held back` : 'All on the table'}
      detail={`${units.length - held} of ${countLabel(units.length, 'unit')} deploy`}
    />
  )
}

export function PrebattleAnswer({ side, rule }: { side: Side; rule: 'infiltrators' | 'scouts' }) {
  const { onTable, carrying } = prebattleCounts(side, rule)
  if (!onTable) return <Answer value={noUnits(side)} tone="quiet" />
  return rule === 'infiltrators' ? (
    <Answer value={`${onTable} to deploy`} detail={carrying ? `${carrying} infiltrating` : 'None infiltrating'} />
  ) : (
    <Answer value={carrying ? countLabel(carrying, 'scout') : 'No moves'} detail="Before the first turn" />
  )
}
