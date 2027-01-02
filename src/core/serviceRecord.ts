/** Folded with the same outcome and score functions as the leaderboard; no second record is stored. */

import { groupBy } from './collections'
import { isGuestSeat } from './newBattle'
import { routeSlug } from './slug'
import { pointsLabel } from './battleFormat'
import type { BattleDigest } from './battleDigest'
import {
  armyOf,
  battleOutcome,
  opponentScore,
  sideScore,
  type StandingBattle,
  type StandingFaction,
  type BattleOutcome,
  winRate,
} from './standings'

/**
 * `cp` is what was actually paid, including a board-made price, and `reference` the page printing it where the server found
 * one.
 */
export type StratagemPlay = {
  key: string
  name: string
  cp: number
  detachment?: string
  reference?: { catalogueId: string; detachmentId: string }
}

export type CardPlay = { key: string; name: string; points: number; reference?: { packId: string; cardId: string } }

type MissionPlay = { key: string; name: string; reference?: { packId: string; you: string; opponent: string } }

export type SeatPlay = { cpSpent: number; stratagems: readonly StratagemPlay[]; cards: readonly CardPlay[]; primary: MissionPlay | null }

/**
 * The fold has already skipped every undone command, so an undone stratagem was never used and a card put back the moment
 * it was drawn never held.
 */
export function seatPlays(digest: BattleDigest): SeatPlay[] {
  return digest.seats.map((seat) => ({
    cpSpent: seat.cpSpent,
    stratagems: seat.stratagems,
    cards: seat.cards,
    primary: seat.primaryCard,
  }))
}

export type RecordBattle = StandingBattle & {
  /** Null until the battle has begun. */
  firstPlayerId: string | null
  /** `scores` only carries primary and secondary added together. */
  primaries: readonly number[]
  secondaries: readonly number[]
  detachments: readonly (readonly string[])[]
  settings: { missionPackId: string | null; limit: number | null }
  plays: readonly SeatPlay[]
}

export type Split = { battles: number; won: number; lost: number; drawn: number; rate: number }

export type PerformanceRow = { key: string; label: string; total: Split; months: { month: string; split: Split }[] }
export type PersonalPerformance = { detachments: PerformanceRow[]; missions: PerformanceRow[]; sizes: PerformanceRow[] }

export type ServiceRecord = {
  battles: number
  won: number
  lost: number
  drawn: number
  rate: number
  goingFirst: Split
  goingSecond: Split
  /** Over everything, and over each kind of result. */
  averagePoints: number
  averageInWins: number
  averageInLosses: number
  /** In the battles they lost, per battle. */
  lossDifferential: number
  averagePrimary: number
  averageSecondary: number
  /** Counting back from the most recent battle. */
  currentStreak: number
  longestStreak: number
  /** On stratagems, and anything else the log records as spent. */
  averageCpSpent: number
  /** Most used first. */
  stratagems: StratagemRecord[]
  /** By win rate, among those used in at least `RECORD_SAMPLE` battles. */
  bestStratagem: StratagemRecord | null
  worstStratagem: StratagemRecord | null
  /** Most held first. */
  cards: CardRecord[]
  /** By points per battle held, among those held at least `RECORD_SAMPLE` times. */
  bestCard: CardRecord | null
  worstCard: CardRecord | null
  primaryMissions: MissionRecord[]
  opposingFactions: FactionRecord[]
  opponents: OpponentRecord[]
}

/** `battles` counts the battles the stratagem was used in; `rate` is the win rate across them. */
export type StratagemRecord = {
  key: string
  name: string
  uses: number
  cp: number
  battles: number
  rate: number
  reference?: StratagemPlay['reference']
}

/** `scored` counts the battles the card banked any points in; `average` is its points per battle held. */
export type CardRecord = {
  key: string
  name: string
  held: number
  scored: number
  points: number
  average: number
  reference?: CardPlay['reference']
}

type MissionRecord = Omit<Split, 'rate'> & { key: string; name: string; averagePoints: number; reference?: MissionPlay['reference'] }

type FactionRecord = Split & { faction: StandingFaction }

type OpponentRecord = Split & {
  id: string
  name: string
  image: string | null
  colour: string | null
  /** How the last few battles went, oldest first. */
  form: BattleOutcome[]
}

const FORM_SHOWN = 5

/** The fewest battles before a card or stratagem can be the best or the worst. */
export const RECORD_SAMPLE = 3

/** Every absent field means "all of them". */
export type RecordFilter = {
  faction?: string
  detachment?: string
  opponentFaction?: string
  opponentDetachment?: string
  opponentId?: string
  missionPackId?: string
  limit?: number
}

type Appearance = {
  battle: RecordBattle
  side: number
  seat: number
  result: BattleOutcome
  points: number
}

function appearances(battles: readonly RecordBattle[], playerId: string): Appearance[] {
  return battles
    .filter((battle) => battle.status === 'finished')
    .flatMap((battle) => {
      const seat = battle.playerIds.indexOf(playerId)
      const side = battle.sides[seat]
      if (seat === -1 || side === undefined) return []
      return [{ battle, seat, side, result: battleOutcome(battle, side), points: sideScore(battle, side) }]
    })
    .toSorted((one, other) => one.battle.lastActivity - other.battle.lastActivity)
}

/** A 2v2 has two of them, sharing their side's score. */
const opposingSeats = (appearance: Appearance) => appearance.battle.sides.flatMap((side, seat) => (side === appearance.side ? [] : [seat]))

function matches(appearance: Appearance, filter: RecordFilter) {
  const { battle, seat } = appearance
  const opponents = opposingSeats(appearance)
  const mine = (values: readonly (readonly string[])[]) => values[seat] ?? []
  const army = (at: number) => (battle.factions[at] ? armyOf(battle.factions[at]) : undefined)
  if (filter.faction !== undefined && army(seat) !== filter.faction) return false
  if (filter.detachment !== undefined && !mine(battle.detachments).includes(filter.detachment)) return false
  if (filter.missionPackId !== undefined && battle.settings.missionPackId !== filter.missionPackId) return false
  if (filter.limit !== undefined && battle.settings.limit !== filter.limit) return false
  if (filter.opponentId !== undefined && !opponents.some((other) => battle.playerIds[other] === filter.opponentId)) return false
  if (filter.opponentFaction !== undefined && !opponents.some((other) => army(other) === filter.opponentFaction)) return false
  const wanted = filter.opponentDetachment
  if (wanted !== undefined && !opponents.some((other) => (battle.detachments[other] ?? []).includes(wanted))) return false
  return true
}

const matching = (battles: readonly RecordBattle[], playerId: string, filter: RecordFilter) =>
  appearances(battles, playerId).filter((one) => matches(one, filter))

/** Null until the battle begins. */
function wentFirst(appearance: Appearance): boolean | null {
  const first = appearance.battle.firstPlayerId
  if (!first) return null
  const side = appearance.battle.sides[appearance.battle.playerIds.indexOf(first)]
  return side === undefined ? null : side === appearance.side
}

function split(taken: readonly Appearance[]): Split {
  const counts = {
    battles: taken.length,
    won: taken.filter((one) => one.result === 'won').length,
    lost: taken.filter((one) => one.result === 'lost').length,
    drawn: taken.filter((one) => one.result === 'drawn').length,
  }
  return { ...counts, rate: winRate(counts) }
}

export function personalPerformance(battles: readonly RecordBattle[], playerId: string, filter: RecordFilter = {}): PersonalPerformance {
  const taken = matching(battles, playerId, filter)
  const rows = (choices: (one: Appearance) => readonly { key: string; label: string }[]): PerformanceRow[] => {
    const groups = new Map<string, { label: string; appearances: Appearance[] }>()
    for (const one of taken) {
      for (const choice of choices(one)) {
        const group = groups.get(choice.key) ?? { label: choice.label, appearances: [] }
        group.appearances.push(one)
        groups.set(choice.key, group)
      }
    }
    return [...groups]
      .map(([key, { label, appearances: played }]) => {
        const byMonth = groupBy(played, (one) => new Date(one.battle.lastActivity).toISOString().slice(0, 7))
        return {
          key,
          label,
          total: split(played),
          months: [...byMonth]
            .map(([month, entries]) => ({ month, split: split(entries) }))
            .toSorted((left, right) => right.month.localeCompare(left.month)),
        }
      })
      .toSorted((one, other) => other.total.battles - one.total.battles || one.label.localeCompare(other.label))
  }
  return {
    detachments: rows((one) => [...new Set(one.battle.detachments[one.seat] ?? [])].map((name) => ({ key: name, label: name }))),
    missions: rows((one) => {
      const mission = sidePlay(one).primary
      return mission ? [{ key: mission.key, label: mission.name }] : []
    }),
    sizes: rows((one) => {
      const limit = one.battle.settings.limit
      return limit ? [{ key: String(limit), label: pointsLabel(limit) }] : []
    }),
  }
}

const mean = (values: readonly number[]) => (values.length ? values.reduce((total, value) => total + value, 0) / values.length : 0)

/** Consecutive wins: a draw breaks a streak as a loss does. */
function streaks(taken: readonly Appearance[]) {
  let longest = 0
  let running = 0
  for (const one of taken) {
    running = one.result === 'won' ? running + 1 : 0
    longest = Math.max(longest, running)
  }
  return { currentStreak: running, longestStreak: longest }
}

/** Newest first, narrowed exactly as the record is, so the list under a filtered record is the battles it counted. */
export function filterBattles<T extends RecordBattle>(battles: readonly T[], playerId: string, filter: RecordFilter = {}): T[] {
  return matching(battles, playerId, filter)
    .map((one) => one.battle as T)
    .toReversed()
}

export function serviceRecord(battles: readonly RecordBattle[], playerId: string, filter: RecordFilter = {}): ServiceRecord {
  const taken = matching(battles, playerId, filter)
  const wins = taken.filter((one) => one.result === 'won')
  const losses = taken.filter((one) => one.result === 'lost')
  const first = taken.filter((one) => wentFirst(one) === true)
  const second = taken.filter((one) => wentFirst(one) === false)
  return {
    ...split(taken),
    goingFirst: split(first),
    goingSecond: split(second),
    averagePoints: mean(taken.map((one) => one.points)),
    averageInWins: mean(wins.map((one) => one.points)),
    averageInLosses: mean(losses.map((one) => one.points)),
    lossDifferential: mean(losses.map((one) => opponentScore(one.battle, one.side) - one.points)),
    averagePrimary: mean(taken.map((one) => sideScore({ sides: one.battle.sides, scores: one.battle.primaries }, one.side))),
    averageSecondary: mean(taken.map((one) => sideScore({ sides: one.battle.sides, scores: one.battle.secondaries }, one.side))),
    ...streaks(taken),
    ...resources(taken),
    ...cardRecords(taken),
    primaryMissions: missionRecords(taken),
    opposingFactions: factionRecords(taken),
    opponents: opponentRecords(taken),
  }
}

/**
 * A side is one pool of command points, stratagems and cards, so an ally is credited with the whole side's, as `sideScore`
 * adds its points.
 */
function sidePlay(appearance: Appearance) {
  const plays = appearance.battle.sides.flatMap((side, seat) => (side === appearance.side ? (appearance.battle.plays[seat] ?? []) : []))
  return {
    cpSpent: plays.reduce((total, play) => total + play.cpSpent, 0),
    stratagems: plays.flatMap((play) => play.stratagems),
    cards: [...new Map(plays.flatMap((play) => play.cards).map((card) => [card.key, card])).values()],
    primary: plays.find((play) => play.primary)?.primary ?? null,
  }
}

/**
 * Catalogue revisions have re-keyed the same card and logs keep the key they were written with, so the name is the identity
 * that holds.
 */
const rowIdentity = ({ name }: { name: string }) => routeSlug(name)

/** Newest first, so a row keeps the key, name and page its most recent battle gave it. */
const newestFirst = (taken: readonly Appearance[]) => taken.toReversed().map((one) => ({ one, play: sidePlay(one) }))

function resources(taken: readonly Appearance[]) {
  const played = newestFirst(taken)
  const rows = new Map<string, StratagemRecord>()
  const usedIn = new Map<string, Set<Appearance>>()
  for (const { one, play } of played) {
    for (const use of play.stratagems) {
      const identity = rowIdentity(use)
      const row = rows.get(identity) ?? { key: use.key, name: use.name, uses: 0, cp: 0, battles: 0, rate: 0 }
      row.uses += 1
      row.cp += use.cp
      if (!row.reference && use.reference) row.reference = use.reference
      rows.set(identity, row)
      usedIn.set(identity, (usedIn.get(identity) ?? new Set()).add(one))
    }
  }
  const sorted = [...rows.values()]
    .map((row) => {
      const { battles, rate } = split([...(usedIn.get(rowIdentity(row)) ?? [])])
      return { ...row, battles, rate }
    })
    .toSorted((one, other) => other.uses - one.uses || other.cp - one.cp || one.name.localeCompare(other.name))
  const { best, worst } = extremes(
    sorted,
    (row) => row.battles,
    (row) => row.rate,
  )
  return {
    averageCpSpent: mean(played.map(({ play }) => play.cpSpent)),
    stratagems: sorted,
    bestStratagem: best,
    worstStratagem: worst,
  }
}

/**
 * Read only among rows seen in `RECORD_SAMPLE` battles, so one lucky game cannot top the table, and only once two qualify;
 * ties go to the row seen in more battles, then by name.
 */
function extremes<Row extends { name: string }>(rows: readonly Row[], seen: (row: Row) => number, score: (row: Row) => number) {
  const ranked = rows
    .filter((row) => seen(row) >= RECORD_SAMPLE)
    .toSorted((one, other) => score(other) - score(one) || seen(other) - seen(one) || one.name.localeCompare(other.name))
  const enough = ranked.length >= 2
  return { best: enough ? (ranked[0] ?? null) : null, worst: enough ? (ranked.at(-1) ?? null) : null }
}

function cardRecords(taken: readonly Appearance[]) {
  const rows = new Map<string, CardRecord>()
  for (const { play } of newestFirst(taken)) {
    for (const card of play.cards) {
      const identity = rowIdentity(card)
      const row = rows.get(identity) ?? { key: card.key, name: card.name, held: 0, scored: 0, points: 0, average: 0 }
      row.held += 1
      row.scored += card.points > 0 ? 1 : 0
      row.points += card.points
      if (!row.reference && card.reference) row.reference = card.reference
      rows.set(identity, row)
    }
  }
  const cards = [...rows.values()]
    .map((row) => ({ ...row, average: row.points / row.held }))
    .toSorted((one, other) => other.held - one.held || other.average - one.average || one.name.localeCompare(other.name))
  const { best, worst } = extremes(
    cards,
    (card) => card.held,
    (card) => card.average,
  )
  return { cards, bestCard: best, worstCard: worst }
}

function missionRecords(taken: readonly Appearance[]): MissionRecord[] {
  const rows = new Map<string, { row: MissionRecord; points: number }>()
  for (const { one, play } of newestFirst(taken)) {
    if (!play.primary) continue
    const { key, name, reference } = play.primary
    const entry = rows.get(key) ?? { row: { key, name, battles: 0, won: 0, lost: 0, drawn: 0, averagePoints: 0 }, points: 0 }
    entry.row.battles += 1
    entry.row[one.result] += 1
    entry.points += one.points
    if (!entry.row.reference && reference) entry.row.reference = reference
    rows.set(key, entry)
  }
  return [...rows.values()]
    .map(({ row, points }) => ({ ...row, averagePoints: points / row.battles }))
    .toSorted((one, other) => other.battles - one.battles || other.won - one.won || one.name.localeCompare(other.name))
}

/** A 2v2 against two of the same army counts once, as its facet does. */
function factionRecords(taken: readonly Appearance[]): FactionRecord[] {
  const rows = new Map<string, { faction: StandingFaction; against: Appearance[] }>()
  for (const { one } of newestFirst(taken)) {
    const facing = new Map(
      opposingSeats(one).flatMap((seat) => {
        const faction = one.battle.factions[seat]
        return faction ? [[armyOf(faction), faction] as const] : []
      }),
    )
    for (const [army, faction] of facing) {
      const row = rows.get(army) ?? { faction, against: [] }
      row.against.push(one)
      rows.set(army, row)
    }
  }
  return [...rows.values()]
    .map(({ faction, against }) => ({ faction, ...split(against) }))
    .toSorted(
      (one, other) =>
        other.battles - one.battles || other.rate - one.rate || one.faction.displayName.localeCompare(other.faction.displayName),
    )
}

/** Signed-in players only, named as their most recent battle named them. */
function opponentRecords(taken: readonly Appearance[]): OpponentRecord[] {
  const rows = new Map<string, { name: string; image: string | null; colour: string | null; against: Appearance[] }>()
  for (const { one } of newestFirst(taken)) {
    for (const seat of opposingSeats(one)) {
      const id = one.battle.playerIds[seat]
      if (!id || isGuestSeat(id)) continue
      const row = rows.get(id) ?? {
        name: one.battle.players[seat] ?? '',
        image: one.battle.playerDetails?.find((player) => player.id === id)?.image ?? null,
        colour: one.battle.playerDetails?.find((player) => player.id === id)?.colour ?? null,
        against: [],
      }
      row.against.push(one)
      rows.set(id, row)
    }
  }
  return [...rows]
    .map(([id, { name, image, colour, against }]) => ({
      id,
      name,
      image,
      colour,
      form: against
        .slice(0, FORM_SHOWN)
        .map((one) => one.result)
        .toReversed(),
      ...split(against),
    }))
    .toSorted((one, other) => other.battles - one.battles || other.rate - one.rate || one.name.localeCompare(other.name))
}

/** `latest` is when the most recent of its battles was last played. */
export type Facet = { value: string; label: string; battles: number; latest: number; image?: string | null }

export type RecordFacets = {
  factions: Facet[]
  detachments: Facet[]
  opponentFactions: Facet[]
  opponentDetachments: Facet[]
  opponents: Facet[]
  missionPacks: Facet[]
  limits: Facet[]
}

/** Only the values this player's battles hold, as an option that narrows to nothing wastes a tap. */
export function recordFacets(battles: readonly RecordBattle[], playerId: string): RecordFacets {
  const taken = appearances(battles, playerId)
  const tally = new Map<keyof RecordFacets, Map<string, Facet>>()
  let playedAt = 0
  const add = (dimension: keyof RecordFacets, value: string | null | undefined, label: string, image?: string | null) => {
    if (value === null || value === undefined || value === '') return
    const dimensionTally = tally.get(dimension) ?? new Map<string, Facet>()
    const seen = dimensionTally.get(value)
    dimensionTally.set(value, {
      value,
      label,
      battles: (seen?.battles ?? 0) + 1,
      latest: Math.max(seen?.latest ?? 0, playedAt),
      ...(image !== undefined ? { image } : seen?.image !== undefined ? { image: seen.image } : {}),
    })
    tally.set(dimension, dimensionTally)
  }
  for (const one of taken) {
    const { battle, seat } = one
    playedAt = battle.lastActivity
    const own = battle.factions[seat]
    add('factions', own && armyOf(own), own?.displayName ?? '')
    for (const detachment of battle.detachments[seat] ?? []) add('detachments', detachment, detachment)
    add('missionPacks', battle.settings.missionPackId, battle.settings.missionPackId ?? '')
    if (battle.settings.limit !== null) add('limits', String(battle.settings.limit), pointsLabel(battle.settings.limit))
    // One battle counts once per dimension, so a 2v2 whose pair brought the same
    // army does not tally as two battles against it.
    const seats = opposingSeats(one)
    const facing = new Map(
      seats.flatMap((other) => (battle.factions[other] ? [[armyOf(battle.factions[other]), battle.factions[other]]] : [])),
    )
    for (const [army, faction] of facing) add('opponentFactions', army, faction.displayName)
    for (const detachment of new Set(seats.flatMap((other) => battle.detachments[other] ?? []))) {
      add('opponentDetachments', detachment, detachment)
    }
    // A guest seat belongs to one battle, so it narrows nothing a battle list does not already show.
    for (const other of seats.filter((at) => !isGuestSeat(battle.playerIds[at] ?? ''))) {
      add('opponents', battle.playerIds[other], battle.players[other] ?? 'Unknown player', battle.playerDetails?.[other]?.image)
    }
  }
  const dimension = (key: keyof RecordFacets) =>
    [...(tally.get(key)?.values() ?? [])].toSorted((one, other) => other.battles - one.battles || one.label.localeCompare(other.label))
  return {
    factions: dimension('factions'),
    detachments: dimension('detachments'),
    opponentFactions: dimension('opponentFactions'),
    opponentDetachments: dimension('opponentDetachments'),
    opponents: dimension('opponents'),
    missionPacks: dimension('missionPacks'),
    limits: dimension('limits'),
  }
}
