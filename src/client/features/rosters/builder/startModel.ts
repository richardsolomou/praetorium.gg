import type { ScoutsTransport } from '../../../../core/scoutsTransport'
import type { SubmittedUnit, UnitState } from '../../../../core/battle'
import {
  canTransport,
  fieldedUnits,
  plannedList,
  plannedStartRefusals,
  strategicReservePoints,
  transportAboard,
  transportLabel,
  transportLoadOf,
  type UnitFormation,
} from '../../../../core/battleUnits'
import { attachedUnitList, attachedUnitName, joinedWith, scoutingPassengers } from '../../../../core/attachedUnits'
import { inertUnits, type PlannedStart } from '../../../../core/startingPlan'
import { shelvesOf } from '../../../unitGroups'
import type { KeyedPick } from '../rosterPicks'

/**
 * What a planned unit's card shows; a unit starting on the battlefield shows nothing. `planned` tells a plan from where a battle has it,
 * and `passenger` is the card whose planned embark it shows, an attached unit's by its bodyguard.
 */
export type StartTag = { label: string; name?: string; planned?: true; passenger?: number; redeploys?: true }

/** The transport a unit starts in, by its card. */
export type Ride = { transport: number; name: string }

export const startTagText = ({ label, name }: StartTag) => (name === undefined ? label : `${label} ${name}`)

const RESERVE_LABELS = {
  'strategic-reserves': 'Strategic reserves',
  'deep-strike': 'Deep strike',
  redeploy: 'Redeploy to reserves',
} as const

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

type Start = Pick<UnitState, 'formation'> & { transportKey?: string; redeploys?: true }

const tagOf = (fielded: readonly UnitState[], start: Start): StartTag | null => {
  if (start.formation === 'battlefield') return null
  if (start.redeploys) return { label: RESERVE_LABELS.redeploy, redeploys: true }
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
    if (!tag) continue
    const passenger = host.plannedStart?.formation === 'embarked' ? { passenger: card(host) } : {}
    for (const unit of [host, ...joined]) tags.set(card(unit), host.plannedStart ? { ...tag, planned: true, ...passenger } : tag)
  }
  return tags
}

/**
 * The army as its plan starts it: `dropped` names the units whose start the list can no longer hold, judging those in `edited` last, so
 * an edit that overfills a transport names the unit it changed. A plan over the reserve limit is the player's to settle, so none is
 * dropped for that.
 */
export function startedList(
  submitted: readonly SubmittedUnit[],
  cardOf: CardOf = (at) => at,
  edited: readonly number[] = [],
  scoutsTransport?: ScoutsTransport,
) {
  const { fielded, card } = fieldedWithCards(submitted, cardOf)
  const { units, refused } = plannedList(
    fielded,
    undefined,
    fielded.flatMap((unit) => (edited.includes(card(unit)) ? [unit.key] : [])),
  )
  const folded = attachedUnitList(units, scoutsTransport)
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
        const scouting = canTransport(transport) ? scoutingPassengers(folded, transport, scoutsTransport) : []
        return scouting.length
          ? [[card(transport), scouting.map(({ host, joined }) => [host, ...joined].map((unit) => named(units, unit)).join(' + '))]]
          : []
      }),
    ),
    // Keep imported or saved reserve plans visible for the player to change.
    dropped: refused
      .filter(({ refusal }) => refusal.code !== 'starting-reserves-excluded')
      .map(({ unitKey, start }) => {
        const unit = units.find((candidate) => candidate.key === unitKey)!
        const tag = tagOf(units, start)
        return { card: card(unit), name: named(units, unit), place: tag?.name ?? (tag ? tag.label.toLocaleLowerCase() : 'its transport') }
      }),
  }
}

/** `value` tells one choice from another in the row's menu; a null `start` is the battlefield, and `ride` the transport it embarks in. */
type StartChoice = { value: string; label: string; start: PlannedStart | null; reason: string | null; ride?: Ride }
export type StartRow = {
  unitKey: string
  card: number
  /** The whole attached unit's; `unit` is its bodyguard's alone, whose `models` it counts, and `joined` says who is with it. */
  name: string
  unit: string
  joined: string | null
  models: number
  points: number
  value: string
  /** Why its planned start can't happen; a plan over the reserve limit is every reserved unit's, so no one row says it. */
  problem: string | null
  choices: StartChoice[]
}

/** How full the plan leaves a transport, in the places its rule counts. */
export type Load = { label: string; used: number; capacity: number }

/** A unit standing in a start of its own, with those that start inside it; `load` is null where it carries nobody or its capacity is unknown. */
export type StartEntry = { row: StartRow; load: Load | null; aboard: StartRow[] }

/** The units that share a start; `points` adds up theirs and their passengers'. */
export type StartGroup = {
  formation: Exclude<UnitFormation, 'embarked'> | 'redeploy'
  label: string
  points: number
  count: number
  entries: StartEntry[]
}

export const loadOf = (transport: UnitState, passengers: readonly UnitState[]): Load | null => {
  const label = transportAboard(transport, passengers)
  const pools = transportLoadOf(transport, passengers)
  if (label === null || !Array.isArray(pools)) return null
  return {
    label,
    used: pools.reduce((total, pool) => total + pool.used, 0),
    capacity: pools.reduce((total, pool) => total + pool.capacity, 0),
  }
}

const RESERVES = ['deep-strike', 'strategic-reserves', 'redeploy'] as const

/**
 * Reserves first and the battlefield last; a start no unit has is left out. A passenger starts wherever its transport does, so it stands
 * under it. One planned into something that can't carry it from there, such as a unit no longer in the list's transports, stands alone.
 */
function startGroups(fielded: readonly UnitState[], rows: readonly StartRow[], loadAboard: (transportKey: string) => Load | null) {
  const rideOf = (row: StartRow) => {
    const start = row.choices.find((choice) => choice.value === row.value)?.start
    return start?.formation === 'embarked' ? attachedHostKey(fielded, start.transportKey) : undefined
  }
  const standing = new Set(rows.filter((row) => rideOf(row) === undefined).map((row) => row.unitKey))
  const carrierOf = (row: StartRow) => {
    const ride = rideOf(row)
    return ride !== undefined && standing.has(ride) ? ride : undefined
  }
  const entries = rows
    .filter((row) => carrierOf(row) === undefined)
    .map((row): StartEntry => {
      const aboard = rows.filter((other) => carrierOf(other) === row.unitKey)
      return { row, aboard, load: aboard.length ? loadAboard(row.unitKey) : null }
    })
  return [...RESERVES, 'battlefield' as const].flatMap((formation): StartGroup[] => {
    const starting = entries.filter(({ row }) => (rideOf(row) === undefined ? row.value : 'battlefield') === formation)
    if (!starting.length) return []
    const units = starting.flatMap(({ row, aboard }) => [row, ...aboard])
    return [
      {
        formation,
        label: formation === 'battlefield' ? 'Battlefield' : RESERVE_LABELS[formation],
        points: units.reduce((total, row) => total + row.points, 0),
        count: units.length,
        entries: starting,
      },
    ]
  })
}

const attachedHostKey = (fielded: readonly UnitState[], key: string) => fielded.find((unit) => unit.key === key)?.attachedTo ?? key

const valueOf = (start: PlannedStart | null | undefined) =>
  start
    ? start.formation === 'embarked'
      ? `embarked:${start.transportKey}`
      : start.redeploys
        ? 'redeploy'
        : start.formation
    : 'battlefield'

/**
 * Each unit with everywhere it may start, in the order the roster's shelves show them. As the battle's Reserves step does, a unit that can
 * Deep Strike is offered deep strike and strategic reserves only as a redeploy; a transport that can never carry a unit is left out, and one with no
 * room is offered greyed out with why.
 */
export function startRows(submitted: readonly SubmittedUnit[], strategicReserveLimit?: number, cardOf: CardOf = (at) => at) {
  const { fielded, card } = fieldedWithCards(submitted, cardOf)
  const planned = plannedList(fielded)
  const transports = fielded.filter((unit) => canTransport(unit) && !unit.attachedTo)
  const rows = shelvesOf(attachedUnitList(fielded), (unit) => unit.host.group)
    .flatMap((shelf) => shelf.units)
    .map(({ host, joined, formationOptions }): StartRow => {
      const unit = named(fielded, host)
      const companions = joined.map((member) => named(fielded, member))
      const refusal = plannedStartRefusals(fielded, host.key, strategicReserveLimit)
      const held = valueOf(host.plannedStart)
      const riders = [host, ...joined].some(canTransport) ? [] : transports
      const starts: PlannedStart[] = [
        { formation: formationOptions.includes('deep-strike') ? 'deep-strike' : 'strategic-reserves' },
        // Any unit: which rules redeploy one, and how many, is the player's to check.
        { formation: 'strategic-reserves', redeploys: true },
        ...riders.map((transport): PlannedStart => ({ formation: 'embarked', transportKey: transport.key })),
      ]
      // A start its unit is no longer offered stays listed while it stands, so the player sees what to change.
      if (host.plannedStart && !starts.some((start) => valueOf(start) === held)) starts.push(host.plannedStart)
      const heldRefusal = host.plannedStart ? refusal(host.plannedStart) : null
      const choices = starts.flatMap((start): StartChoice[] => {
        const refused = refusal(start)
        const value = valueOf(start)
        if (refused?.code === 'transport-ineligible' && value !== held) return []
        const tag = tagOf(fielded, start)
        const transport = transports.find((candidate) => candidate.key === start.transportKey)
        return tag
          ? [
              {
                value,
                label: startTagText(tag),
                start,
                reason: refused?.message ?? null,
                ...(transport ? { ride: { transport: card(transport), name: named(fielded, transport) } } : {}),
              },
            ]
          : []
      })
      return {
        unitKey: host.key,
        card: card(host),
        name: attachedUnitName(unit, companions),
        unit,
        joined: companions.length ? joinedWith(companions) : null,
        models: host.models,
        points: [host, ...joined].reduce((total, member) => total + member.points, 0),
        value: choices.some((choice) => choice.value === held) ? held : 'battlefield',
        problem: heldRefusal && heldRefusal.code !== 'reserves-over-limit' ? heldRefusal.message : null,
        choices: [{ value: 'battlefield', label: 'Battlefield', start: null, reason: null }, ...choices],
      }
    })
  const loads = new Map(
    transports.map((transport) => [
      transport.key,
      loadOf(
        transport,
        planned.units.filter((unit) => unit.embarkedIn === transport.key),
      ),
    ]),
  )
  return {
    rows,
    /** The same rows by where the plan starts them, as the dialog shows them. */
    groups: startGroups(fielded, rows, (key) => loads.get(key) ?? null),
    reservePoints: strategicReservePoints(planned.units),
    /** By a transport's card, how full the plan leaves it, where its capacity is known. */
    loads: new Map(transports.map((transport) => [card(transport), loads.get(transport.key)?.label ?? null])),
  }
}

/** A unit and a transport it may ride in, by their cards; `reason` says why the transport can't take it now. */
export type EmbarkChoice = Ride & { passenger: number; unit: string; load: string | null; reason: string | null }

/** What a card says and offers of transports beside its start tag: a unit's to board, and a transport's load and who may join it. */
export type EmbarkCard = { carries: string[]; canBoard: EmbarkChoice[]; canCarry: EmbarkChoice[] }

export const NO_EMBARK: EmbarkCard = { carries: [], canBoard: [], canCarry: [] }

const roomFirst = (choices: readonly EmbarkChoice[]) =>
  choices.toSorted((left, right) => Number(left.reason !== null) - Number(right.reason !== null))

/** The dialog's embarks as the cards offer them: a unit aboard one transport is offered no other until it is taken out. */
export function embarkCards(submitted: readonly SubmittedUnit[], strategicReserveLimit?: number, cardOf?: CardOf) {
  if (!submitted.some(canTransport)) return new Map<number, EmbarkCard>()
  return embarkOffers(startRows(submitted, strategicReserveLimit, cardOf))
}

export function embarkOffers({ rows, loads }: Pick<ReturnType<typeof startRows>, 'rows' | 'loads'>) {
  const cards = new Map<number, EmbarkCard>()
  const at = (key: number) => {
    const known = cards.get(key)
    if (known) return known
    const fresh: EmbarkCard = { carries: [], canBoard: [], canCarry: [] }
    cards.set(key, fresh)
    return fresh
  }
  for (const row of rows) {
    const rides = row.choices.flatMap(({ value, ride, reason }) => (ride ? [{ value, ride, reason }] : []))
    const held = rides.find(({ value }) => value === row.value)
    if (held) {
      at(held.ride.transport).carries.push(row.name)
      continue
    }
    for (const { ride, reason } of rides) {
      const choice = { ...ride, passenger: row.card, unit: row.name, load: loads.get(ride.transport) ?? null, reason }
      at(row.card).canBoard.push(choice)
      at(ride.transport).canCarry.push(choice)
    }
  }
  for (const card of cards.values()) {
    card.canBoard = roomFirst(card.canBoard)
    card.canCarry = roomFirst(card.canCarry)
  }
  return cards
}

/** Where a dialog's choice starts a unit, by the session keys a pick holds. */
export function pickStart(submitted: readonly SubmittedUnit[], start: PlannedStart | null, cardOf: CardOf) {
  if (!start) return {}
  if (start.formation !== 'embarked') return { startsIn: start.formation, ...(start.redeploys ? { redeploys: true as const } : {}) }
  const at = submitted.findIndex((unit) => unit.key === start.transportKey)
  return at === -1 ? {} : { embarkedIn: cardOf(at) }
}

/** The units a whole list's plan starts off the battlefield, as an event's entry keeps it. */
export const entryPlanOf = (submitted: readonly SubmittedUnit[]) =>
  Object.fromEntries(inertUnits(submitted).flatMap((unit) => (unit.plannedStart ? [[unit.key, unit.plannedStart]] : [])))

const withoutStart = ({ embarkedIn: _embarkedIn, startsIn: _startsIn, redeploys: _redeploys, ...pick }: KeyedPick) => JSON.stringify(pick)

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
