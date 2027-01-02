import { attachedUnitList, type AttachedUnit } from '../../../../core/attachedUnits'
import { DEPLOY_STEPS, type DeployStep } from '../../../../core/battleLimits'
import { UNIT_FORMATIONS } from '../../../../core/battleUnits'
import type { BattleView } from '../../../../core/battleView'
import { type Army, type Side, sideOf } from '../../../sides'
import { countLabel } from '../../../text'
import { formationLabel } from './chrome'
import { reserveUnitLabel } from './reservesModel'

export const isDeployStep = (kind: string): kind is DeployStep => (DEPLOY_STEPS as readonly string[]).includes(kind)

type Standing = AttachedUnit<Army['units'][number]>
type Fielded = { army: Army; unit: Standing; name: string }

// A unit held back is not on the table to deploy or move, and a character and the unit he joined are one unit.
export const onTable = (unit: Standing) => unit.host.formation === 'battlefield'

const fielded = (table: readonly Side[]): Fielded[] =>
  table.flatMap((side) =>
    side.armies.flatMap((army) => {
      const units = attachedUnitList(army.units)
      return units.map((unit) => ({ army, unit, name: reserveUnitLabel(army.units, unit) }))
    }),
  )

/** The units on the table that carry a pre-battle rule, in the order the armies list them. */
export const unitsWith = (table: readonly Side[], rule: 'infiltrators' | 'scouts') =>
  fielded(table).filter(({ unit }) => onTable(unit) && unit.prebattleRules.includes(rule))

/** The units still to go down, as a tick names them. */
export const unplacedUnits = (table: readonly Side[]) =>
  fielded(table)
    .filter(({ unit }) => onTable(unit) && !unit.host.placed)
    .map(({ army, unit }) => ({ playerId: army.playerId, key: unit.host.key }))

/**
 * The side whose turn it is to set up a unit, as the ticks have it: the defender sets up first and the sides alternate until one has
 * nothing left. Nothing before the table says who attacks.
 */
export function placesNext({ attackerId }: Pick<BattleView, 'attackerId'>, table: readonly Side[]): Side | undefined {
  const attacker = sideOf(table, attackerId)
  const defender = attacker && table.find((side) => side.index !== attacker.index)
  if (!defender) return undefined
  const [defending, attacking] = [defender, attacker].map((side) => {
    const standing = fielded([side]).filter(({ unit }) => onTable(unit))
    const placed = standing.filter(({ unit }) => unit.host.placed).length
    return { placed, left: standing.length - placed }
  })
  if (!defending!.left) return attacking!.left ? attacker : undefined
  return !attacking!.left || defending!.placed <= attacking!.placed ? defender : attacker
}

export const firstTurnSide = (view: Pick<BattleView, 'firstPlayerId'>, table: readonly Side[]) => sideOf(table, view.firstPlayerId)?.index

/** Whether the pre-battle moves wait on who goes first, which only a table with both sides can record. */
export const awaitsRollOff = (view: Pick<BattleView, 'firstPlayerId'>, table: readonly Side[]) =>
  table.length > 1 && firstTurnSide(view, table) === undefined

/** The steps these armies have: none before a list with units is in, and no moves where no unit makes one. */
export function deployStepsFor(table: readonly Side[]): DeployStep[] {
  if (!fielded(table).length) return []
  return DEPLOY_STEPS.filter((step) => step !== 'moves' || unitsWith(table, 'scouts').length > 0)
}

const named = (units: Fielded[]) => (units.length === 1 ? units[0]!.name : countLabel(units.length, 'unit'))

/** Whether any unit is down, or held back, so the step has progress to show. */
export const deployStepBegun = (step: DeployStep, table: readonly Side[]) =>
  fielded(table).some(({ unit }) => (step === 'deploy' ? unit.host.placed : step === 'reserves' && !onTable(unit)))

/** What each step comes to for the whole table, in one line, as its row reads it. */
export function deployStepText(step: DeployStep, table: readonly Side[], rollOff = false) {
  const units = fielded(table)
  if (step === 'reserves') {
    const held = UNIT_FORMATIONS.filter((formation) => formation !== 'battlefield').flatMap((formation) => {
      const there = units.filter(({ unit }) => unit.host.formation === formation)
      if (!there.length) return []
      return [`${named(there)} ${formation === 'embarked' ? 'embarked' : `in ${formationLabel(formation).toLowerCase()}`}`]
    })
    return held.length ? held.join(' · ') : 'Every unit starts on the battlefield'
  }
  if (step === 'moves') return `${rollOff ? 'Roll for the first turn, then ' : ''}Scouts: ${named(unitsWith(table, 'scouts'))}`
  const down = units.filter(({ unit }) => onTable(unit))
  const infiltrators = unitsWith(table, 'infiltrators')
  return [
    `${down.filter(({ unit }) => unit.host.placed).length} of ${countLabel(down.length, 'unit')} placed`,
    ...(infiltrators.length ? [`Infiltrators: ${named(infiltrators)}`] : []),
  ].join(' · ')
}

export function deployStepCount(step: DeployStep, side: Side) {
  if (step === 'moves') return String(unitsWith([side], 'scouts').length)
  const units = fielded([side])
  const down = units.filter(({ unit }) => onTable(unit))
  if (step === 'reserves') return `${units.length - down.length} held`
  return `${down.filter(({ unit }) => unit.host.placed).length}/${down.length}`
}
