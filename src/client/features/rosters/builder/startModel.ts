import {
  canTransport,
  fieldedUnits,
  plannedList,
  plannedStartRefusals,
  strategicReservePoints,
  type SubmittedUnit,
  transportLabel,
  type UnitState,
} from '../../../../core/battle'
import { attachedUnitList, attachedUnitName, scoutingPassengers } from '../../../../core/attachedUnits'
import { inertUnits, type PlannedStart } from '../../../../core/startingPlan'
import { shelvesOf } from '../../../unitGroups'
import type { KeyedPick } from '../rosterPicks'

/** What a planned unit's card shows; a unit starting on the battlefield shows nothing. `planned` tells a plan from where a battle has it. */
export type StartTag = { label: string; name?: string; planned?: true }

/** The transport a unit starts in, by its card. */
export type Ride = { transport: number; name: string }

export const startTagText = ({ label, name }: StartTag) => (name === undefined ? label : `${label} ${name}`)

const RESERVE_LABELS = { 'strategic-reserves': 'Strategic reserves', 'deep-strike': 'Deep strike' } as const

/** Submitted units as a card or dialog names them, an attached unit's card by each of its members. */
type CardOf = (at: number) => number

/** A battle's units stand where it has them, whatever was planned for them. */
const unplanned = (unit: SubmittedUnit & Partial<Pick<UnitState, 'formation'>>): SubmittedUnit =>
  unit.formation === undefined ? unit : { ...unit, plannedStart: undefined }

const fieldedWithCards = (submitted: readonly SubmittedUnit[], cardOf: CardOf) => {
  const fielded = fieldedUnits(inertUnits(submitted).map(unplanned))
  const cards = new Map(fielded.map((unit, at) => [unit.key, cardOf(at)]))
  return { fielded, card: (unit: UnitState) => cards.get(unit.key)! }
}

const named = (fielded: readonly UnitState[], unit: UnitState) => transportLabel(fielded, unit.key) ?? unit.name

type Start = Pick<UnitState, 'formation'> & { transportKey?: string }

const tagOf = (fielded: readonly UnitState[], start: Start): StartTag | null => {
  if (start.formation === 'battlefield') return null
  if (start.formation !== 'embarked') return { label: RESERVE_LABELS[start.formation] }
  const transport = fielded.find((unit) => unit.key === start.transportKey)
  return transport ? { label: 'Embarked in', name: named(fielded, transport) } : null
}

/**
 * Where each unit off the battlefield starts, or stands in a battle. An impossible or crowded plan keeps its tag, as the plan still says
 * so; the dialog and the battle judge it.
 */
export function startTags(submitted: readonly SubmittedUnit[], cardOf: CardOf = (at) => at) {
  const { fielded, card } = fieldedWithCards(submitted, cardOf)
  const tags = new Map<number, StartTag>()
  for (const { host, joined } of attachedUnitList(fielded)) {
    const tag = tagOf(fielded, host.plannedStart ?? { formation: host.formation, transportKey: host.embarkedIn })
    if (tag) for (const unit of [host, ...joined]) tags.set(card(unit), host.plannedStart ? { ...tag, planned: true } : tag)
  }
  return tags
}

/**
 * The army as its plan starts it: `dropped` names the units whose start the list can no longer hold, judging those in `edited` last, so
 * an edit that overfills a transport names the unit it changed. A plan over the reserve limit is the player's to settle, so none is
 * dropped for that.
 */
export function startedList(submitted: readonly SubmittedUnit[], cardOf: CardOf = (at) => at, edited: readonly number[] = []) {
  const { fielded, card } = fieldedWithCards(submitted, cardOf)
  const { units, refused } = plannedList(
    fielded,
    undefined,
    fielded.flatMap((unit) => (edited.includes(card(unit)) ? [unit.key] : [])),
  )
  const folded = attachedUnitList(units)
  return {
    /** The units that do start in a transport, unlike `startTags`, which keep a plan its transport can't hold. */
    aboard: new Map(
      folded.flatMap(({ host }): [number, Ride][] => {
        const transport = units.find((unit) => unit.key === host.embarkedIn)
        return transport ? [[card(host), { transport: card(transport), name: named(units, transport) }]] : []
      }),
    ),
    /** By a transport's card, the units it starts with whose Scouts move it makes, as a Dedicated Transport carrying only them does. */
    scoutsFor: new Map(
      units.flatMap((transport): [number, string[]][] => {
        const scouting = canTransport(transport) ? scoutingPassengers(folded, transport) : []
        return scouting.length
          ? [[card(transport), scouting.map(({ host, joined }) => [host, ...joined].map((unit) => named(units, unit)).join(' + '))]]
          : []
      }),
    ),
    dropped: refused.map(({ unitKey, start }) => {
      const unit = units.find((candidate) => candidate.key === unitKey)!
      const tag = tagOf(units, start)
      return { card: card(unit), name: named(units, unit), place: tag?.name ?? (tag ? tag.label.toLocaleLowerCase() : 'its transport') }
    }),
  }
}

/** `value` tells one choice from another in the row's select; a null `start` is the battlefield. */
type StartChoice = { value: string; label: string; start: PlannedStart | null; reason: string | null }
export type StartRow = { unitKey: string; card: number; name: string; value: string; choices: StartChoice[] }

const valueOf = (start: PlannedStart | null | undefined) =>
  start ? (start.formation === 'embarked' ? `embarked:${start.transportKey}` : start.formation) : 'battlefield'

/**
 * Each unit with everywhere it may start, in the order the roster's shelves show them. As the battle's Reserves step does, a unit that can
 * Deep Strike is offered deep strike and never strategic reserves; a transport that can never carry a unit is left out, and one with no
 * room is offered greyed out with why.
 */
export function startRows(submitted: readonly SubmittedUnit[], strategicReserveLimit?: number, cardOf: CardOf = (at) => at) {
  const { fielded, card } = fieldedWithCards(submitted, cardOf)
  const planned = plannedList(fielded)
  const transports = fielded.filter((unit) => canTransport(unit) && !unit.attachedTo)
  const rows = shelvesOf(attachedUnitList(fielded), (unit) => unit.host.group)
    .flatMap((shelf) => shelf.units)
    .map(({ host, joined, formationOptions }): StartRow => {
      const refusal = plannedStartRefusals(fielded, host.key, strategicReserveLimit)
      const held = valueOf(host.plannedStart)
      const riders = [host, ...joined].some(canTransport) ? [] : transports
      const starts: PlannedStart[] = [
        { formation: formationOptions.includes('deep-strike') ? 'deep-strike' : 'strategic-reserves' },
        ...riders.map((transport): PlannedStart => ({ formation: 'embarked', transportKey: transport.key })),
      ]
      // A start its unit is no longer offered stays listed while it stands, so the player sees what to change.
      if (host.plannedStart && !starts.some((start) => valueOf(start) === held)) starts.push(host.plannedStart)
      const choices = starts.flatMap((start): StartChoice[] => {
        const refused = refusal(start)
        const value = valueOf(start)
        if (refused?.code === 'transport-ineligible' && value !== held) return []
        const tag = tagOf(fielded, start)
        return tag ? [{ value, label: startTagText(tag), start, reason: refused?.message ?? null }] : []
      })
      return {
        unitKey: host.key,
        card: card(host),
        name: attachedUnitName(
          named(fielded, host),
          joined.map((unit) => named(fielded, unit)),
        ),
        value: choices.some((choice) => choice.value === held) ? held : 'battlefield',
        choices: [{ value: 'battlefield', label: 'Battlefield', start: null, reason: null }, ...choices],
      }
    })
  return { rows, reservePoints: strategicReservePoints(planned.units) }
}

/** Where a dialog's choice starts a unit, by the session keys a pick holds. */
export function pickStart(submitted: readonly SubmittedUnit[], start: PlannedStart | null, cardOf: CardOf) {
  if (!start) return {}
  if (start.formation !== 'embarked') return { startsIn: start.formation }
  const at = submitted.findIndex((unit) => unit.key === start.transportKey)
  return at === -1 ? {} : { embarkedIn: cardOf(at) }
}

/** The units a whole list's plan starts off the battlefield, as an event's entry keeps it. */
export const entryPlanOf = (submitted: readonly SubmittedUnit[]) =>
  Object.fromEntries(inertUnits(submitted).flatMap((unit) => (unit.plannedStart ? [[unit.key, unit.plannedStart]] : [])))

const withoutStart = ({ embarkedIn: _embarkedIn, startsIn: _startsIn, ...pick }: KeyedPick) => JSON.stringify(pick)

/** The keys of the picks an edit added or changed, leaving out where units start, which only moves them. */
export function editedPicks(before: readonly KeyedPick[], after: readonly KeyedPick[]) {
  const was = new Map(before.map((pick) => [pick.key, withoutStart(pick)]))
  return after.flatMap((pick) => (was.get(pick.key) === withoutStart(pick) ? [] : [pick.key]))
}

/** A unit an edit put back on the battlefield, and the pick as the edit left it. */
type PutBack = { name: string; place: string; pick: KeyedPick }

/** The dropped starts the picks still hold, which the builder puts back. */
export const putBacks = (dropped: readonly { card: number; name: string; place: string }[], picks: readonly KeyedPick[]): PutBack[] =>
  dropped.flatMap(({ card, name, place }) => {
    const pick = picks.find((each) => each.key === card && (each.embarkedIn !== undefined || each.startsIn !== undefined))
    return pick ? [{ name, place, pick }] : []
  })
