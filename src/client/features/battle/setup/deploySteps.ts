import { z } from 'zod'
import { attachedUnitList, type AttachedUnit } from '../../../../core/attachedUnits'
import { UNIT_FORMATIONS } from '../../../../core/battle'
import type { Army, Side } from '../../../sides'
import { parseStored, readStoredValue, useStoredValue, writeStoredValue } from '../../../storedValue'
import { countLabel } from '../../../text'
import { formationLabel } from './chrome'
import { reserveUnitLabel } from './reservesModel'

/** What the table does with the models once the armies are in. The battle records none of it as finished, so a player ticks it off. */
export const DEPLOY_STEPS = ['reserves', 'deploy', 'moves'] as const
export type DeployStep = (typeof DEPLOY_STEPS)[number]
export const isDeployStep = (kind: string): kind is DeployStep => (DEPLOY_STEPS as readonly string[]).includes(kind)

type Standing = AttachedUnit<Army['units'][number]>
type Fielded = { army: Army; unit: Standing; name: string }

// A unit held back is not on the table to deploy or move, and a character and the unit he joined are one unit.
export const onTable = (unit: Standing) => unit.host.formation === 'battlefield'

/** Where a unit's tick on the Deploy list is kept: with the list as it was fielded, so one brought again starts afresh. */
export const placedId = (army: Army, unit: Standing) => `${army.playerId}:${army.rosterSeq ?? ''}|${unit.host.key}`
export const placedKey = (token: string) => `praetorium.placed.${token}`
export const placedSchema = z.array(z.string())

const fielded = (table: readonly Side[]): Fielded[] =>
  table.flatMap((side) =>
    side.armies.flatMap((army) => {
      const units = attachedUnitList(army.units)
      return units.map((unit) => ({ army, unit, name: reserveUnitLabel(units, unit) }))
    }),
  )

/** The units on the table that carry a pre-battle rule, in the order the armies list them. */
export const unitsWith = (table: readonly Side[], rule: 'infiltrators' | 'scouts') =>
  fielded(table).filter(({ unit }) => onTable(unit) && unit.prebattleRules.includes(rule))

/** The steps these armies have: none before a list with units is in, and no moves where no unit makes one. */
export function deployStepsFor(table: readonly Side[]): DeployStep[] {
  if (!fielded(table).length) return []
  return DEPLOY_STEPS.filter((step) => step !== 'moves' || unitsWith(table, 'scouts').length > 0)
}

/** One unit by its name, more by how many they are. */
const named = (units: Fielded[]) => (units.length === 1 ? units[0]!.name : countLabel(units.length, 'unit'))

/** What each step comes to for the whole table, in one line, as its row reads it. */
export function deployStepText(step: DeployStep, table: readonly Side[], placed: ReadonlySet<string>) {
  const units = fielded(table)
  if (step === 'reserves') {
    const held = UNIT_FORMATIONS.filter((formation) => formation !== 'battlefield').flatMap((formation) => {
      const there = units.filter(({ unit }) => unit.host.formation === formation)
      if (!there.length) return []
      return [`${named(there)} ${formation === 'embarked' ? 'embarked' : `in ${formationLabel(formation).toLowerCase()}`}`]
    })
    return held.length ? held.join(' · ') : 'Every unit starts on the battlefield'
  }
  if (step === 'moves') return `Scouts: ${named(unitsWith(table, 'scouts'))}`
  const down = units.filter(({ unit }) => onTable(unit))
  const infiltrators = unitsWith(table, 'infiltrators')
  return [
    `${down.filter(({ army, unit }) => placed.has(placedId(army, unit))).length} of ${countLabel(down.length, 'unit')} placed`,
    ...(infiltrators.length ? [`Infiltrators: ${named(infiltrators)}`] : []),
  ].join(' · ')
}

/** What one side has of a step, as short as its tab on a phone needs: units placed, held back or making a move. */
export function deployStepCount(step: DeployStep, side: Side, placed: ReadonlySet<string>) {
  if (step === 'moves') return String(unitsWith([side], 'scouts').length)
  const units = fielded([side])
  const down = units.filter(({ unit }) => onTable(unit))
  if (step === 'reserves') return `${units.length - down.length} held`
  return `${down.filter(({ army, unit }) => placed.has(placedId(army, unit))).length}/${down.length}`
}

const ticksSchema = z.record(z.string(), z.string())
const ticksKey = (token: string) => `praetorium.deploy-steps.${token}`

/**
 * The steps a player ticked off, kept on this device as the ticks on the Deploy list are: nothing the battle plays with
 * depends on them. A tick stands for the armies it was made for, so another list on the table asks again. Deployment also
 * ticks itself while every unit starting on the table is placed, unless the player took that tick back since the last one
 * went down.
 */
export function useDeployTicks(token: string, table: readonly Side[]) {
  const ticks = parseStored(ticksSchema, useStoredValue(ticksKey(token))) ?? {}
  const armies = table
    .flatMap((side) => side.armies.filter((army) => army.roster).map((army) => `${army.playerId}:${army.rosterSeq ?? ''}`))
    .toSorted()
    .join('|')
  const placed = new Set(parseStored(placedSchema, useStoredValue(placedKey(token))))
  const down = fielded(table).filter(({ unit }) => onTable(unit))
  const allPlaced = down.length > 0 && down.every(({ army, unit }) => placed.has(placedId(army, unit)))
  const store = (step: DeployStep, value: string | null) => {
    const { [step]: _previous, ...rest } = parseStored(ticksSchema, readStoredValue(ticksKey(token))) ?? {}
    const next = value === null ? rest : { ...rest, [step]: value }
    writeStoredValue(ticksKey(token), Object.keys(next).length ? JSON.stringify(next) : null)
  }
  const takenBack = `not ${armies}`
  return {
    ticked: (step: DeployStep) => ticks[step] === armies || (step === 'deploy' && allPlaced && ticks[step] !== takenBack),
    tick: (step: DeployStep, done: boolean) => store(step, done ? armies : step === 'deploy' && allPlaced ? takenBack : null),
    /** A unit went down (`isDown`), or came back up, so a tick taken back before that, or one made with it down, no longer holds. */
    unitPlaced: (isDown: boolean) => {
      if (ticks.deploy === takenBack || (!isDown && ticks.deploy === armies)) store('deploy', null)
    },
  }
}
