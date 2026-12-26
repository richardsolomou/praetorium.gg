import {
  canTransport,
  fieldedUnits,
  startingEmbarkRefusals,
  startingEmbarks,
  type SubmittedUnit,
  transportAboard,
  transportLabel,
  type UnitState,
} from '../../../../core/battle'
import { attachedUnitList, attachedUnits, scoutingPassengers } from '../../../../core/attachedUnits'
import type { KeyedPick } from '../rosterPicks'

/** `passenger` is the card whose choice it shows. */
type EmbarkRow = { label: string; name: string; action: string; passenger: number }

/** A pairing a card's menu offers, greyed out with `reason` when setup would refuse it. */
export type EmbarkChoice = { passenger: number; transport: number; name: string; detail: string | null; reason: string | null }

export type EmbarkCard = {
  ridesIn?: EmbarkRow
  carries: EmbarkRow[]
  canBoard: EmbarkChoice[]
  canCarry: EmbarkChoice[]
  /** The units it starts with whose Scouts move it makes, as a Dedicated Transport carrying only Scouts units does. */
  scoutsFor?: string[]
}

export const NO_EMBARK: EmbarkCard = { carries: [], canBoard: [], canCarry: [] }

export const embarkRows = ({ ridesIn, carries }: EmbarkCard) => [...(ridesIn ? [ridesIn] : []), ...carries]

/** What a unit's card shows; inside an attached unit's outline, only what it carries, as the outline speaks for the unit. */
export const cardEmbark = (card: EmbarkCard, inAttachedUnit: boolean): EmbarkCard =>
  inAttachedUnit ? { ...NO_EMBARK, carries: card.carries, canCarry: card.canCarry } : card

/**
 * `cardOf` names the card for a position in `submitted`, an attached unit boards as one by its bodyguard, impossible
 * pairings are left out rather than greyed out, and cards in `edited` are judged last, so an edit that overfills a
 * transport puts back the unit it changed.
 */
export function embarkCards(
  submitted: readonly SubmittedUnit[],
  cardOf: (at: number) => number = (at) => at,
  edited: readonly number[] = [],
) {
  const fielded = fieldedUnits(submitted)
  const cardOfKey = new Map(fielded.map((unit, at) => [unit.key, cardOf(at)]))
  const card = (unit: UnitState) => cardOfKey.get(unit.key)!
  const started = startingEmbarks(
    fielded,
    fielded.flatMap((unit) => (edited.includes(card(unit)) ? [unit.key] : [])),
  )
  const named = (unit: UnitState) => transportLabel(fielded, unit.key) ?? unit.name
  const transports = fielded.filter((unit) => canTransport(unit) && !unit.attachedTo)
  const folded = attachedUnitList(started)
  const passengers = folded.filter(({ host, joined }) => ![host, ...joined].some(canTransport))
  const aboard = (transport: UnitState) =>
    transportAboard(
      transport,
      started.filter((unit) => unit.embarkedIn === transport.key),
    )
  // Each pairing is judged once and offered on both cards: the passenger's, to board, and the transport's, to carry.
  const pairings = (passenger: UnitState) => {
    const refusal = startingEmbarkRefusals(fielded, passenger.key)
    return transports.flatMap((transport) => {
      const refused = refusal(transport.key)
      if (refused?.code === 'transport-ineligible') return []
      return [{ transport, choice: { passenger: card(passenger), transport: card(transport), reason: refused?.message ?? null } }]
    })
  }
  const offered = (choices: EmbarkChoice[]) =>
    choices.toSorted((left, right) => Number(Boolean(left.reason)) - Number(Boolean(right.reason)))

  const cards = new Map<number, EmbarkCard>(fielded.map((unit) => [card(unit), { carries: [], canBoard: [], canCarry: [] }]))
  for (const { host, joined } of passengers) {
    const transport = transports.find((candidate) => candidate.key === host.embarkedIn)
    if (transport) {
      for (const unit of attachedUnits(started, host.key)) {
        cards.get(card(unit))!.ridesIn = { label: 'Embarked in', name: named(transport), action: 'Remove', passenger: card(host) }
      }
      cards.get(card(transport))!.carries.push({
        label: 'Embarked',
        name: [host, ...joined].map(named).join(' + '),
        action: 'Disembark',
        passenger: card(host),
      })
      // A unit aboard is offered nowhere else, so its only way out is Remove or Disembark.
      continue
    }
    const judged = pairings(host)
    cards.get(card(host))!.canBoard = offered(
      judged.map(({ transport: candidate, choice }) => ({ ...choice, name: named(candidate), detail: aboard(candidate) })),
    )
    const detail = joined.length ? `With ${joined.map(named).join(', ')}` : null
    for (const { transport: candidate, choice } of judged) {
      cards.get(card(candidate))!.canCarry.push({ ...choice, name: named(host), detail })
    }
  }
  for (const transport of transports) {
    const transportCard = cards.get(card(transport))!
    transportCard.canCarry = offered(transportCard.canCarry)
    const scouting = scoutingPassengers(folded, transport)
    if (scouting.length) transportCard.scoutsFor = scouting.map(({ host, joined }) => [host, ...joined].map(named).join(' + '))
  }

  return {
    cards,
    /** Cards whose starting embark the list can no longer hold, with the transport each was in. */
    dropped: started.flatMap((unit) =>
      unit.startingEmbarkRefused && unit.startsEmbarkedIn
        ? [{ card: card(unit), name: named(unit), transport: transportLabel(fielded, unit.startsEmbarkedIn) ?? 'its transport' }]
        : [],
    ),
  }
}

const withoutEmbark = ({ embarkedIn: _embarkedIn, ...pick }: KeyedPick) => JSON.stringify(pick)

/** The keys of the picks an edit added or changed, leaving out starting embarks, which only move units. */
export function editedPicks(before: readonly KeyedPick[], after: readonly KeyedPick[]) {
  const was = new Map(before.map((pick) => [pick.key, withoutEmbark(pick)]))
  return after.flatMap((pick) => (was.get(pick.key) === withoutEmbark(pick) ? [] : [pick.key]))
}

/** A unit an edit put back on the battlefield, and the pick as the edit left it. */
type PutBack = { name: string; transport: string; pick: KeyedPick }

/** The dropped embarks the picks still hold, which the builder puts back. */
export const putBacks = (dropped: readonly { card: number; name: string; transport: string }[], picks: readonly KeyedPick[]): PutBack[] =>
  dropped.flatMap(({ card, name, transport }) => {
    const pick = picks.find((each) => each.key === card && each.embarkedIn !== undefined)
    return pick ? [{ name, transport, pick }] : []
  })
