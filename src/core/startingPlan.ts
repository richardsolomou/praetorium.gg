import type { Roster, SubmittedUnit } from './battle'
import { withStoredCopies } from './customUnits'

export const RESERVE_STARTS = ['strategic-reserves', 'deep-strike'] as const
export type ReserveStart = (typeof RESERVE_STARTS)[number]
/** As a readable list writes and reads them. */
export const RESERVE_START_NAMES: Record<ReserveStart, string> = {
  'strategic-reserves': 'Strategic Reserves',
  'deep-strike': 'Deep Strike',
}

/** Where a player plans to start a unit; a unit without one starts on the battlefield. */
export type PlannedStart = { formation: 'embarked'; transportKey: string } | { formation: ReserveStart; transportKey?: undefined }

/**
 * A sealed list's plan as its player left it after the reveal, by its frozen units' keys. It replaces the whole plan the list was sealed
 * with, so an empty one starts everybody on the battlefield.
 */
export type EntryPlan = Record<string, PlannedStart>

type PlannedPick = { embarkedIn?: number; startsIn?: ReserveStart; attachedTo?: number }

/**
 * The one authority that keeps a starting plan from everybody but its player: every read by somebody else goes through it, before
 * anything is derived from the list, as does an export that isn't told to show the plan.
 */
export function picksWithoutPlan<T extends PlannedPick>(picks: readonly T[]): T[] {
  return picks.map((pick) => {
    if (pick.embarkedIn === undefined && pick.startsIn === undefined) return pick
    const { embarkedIn: _transport, startsIn: _reserves, ...rest } = pick
    return rest as T
  })
}

/** `picksWithoutPlan` for the units a battle or an event froze. Where an older log already placed a unit stays, as that was played. */
export function unitsWithoutPlan<T extends { plannedStart?: PlannedStart }>(units: readonly T[]): T[] {
  return units.map((unit) => {
    if (unit.plannedStart === undefined) return unit
    const { plannedStart: _planned, ...rest } = unit
    return rest as T
  })
}

export function rosterWithoutPlan<T extends Pick<Roster, 'built'>>(roster: T): T {
  const { built } = roster
  if (!built) return roster
  return {
    ...roster,
    built: { ...built, units: unitsWithoutPlan(built.units), ...(built.picks ? { picks: picksWithoutPlan(built.picks) } : {}) },
  }
}

function withInertStart({ startsEmbarkedIn, ...unit }: SubmittedUnit): SubmittedUnit {
  if (startsEmbarkedIn === undefined || unit.plannedStart) return unit
  return { ...unit, plannedStart: { formation: 'embarked', transportKey: startsEmbarkedIn } }
}

export const inertUnits = (units: readonly SubmittedUnit[]) => units.map(withInertStart)

/**
 * A list sealed or fielded by a release before plans started its units embarked by itself (`startsEmbarkedIn`), so whatever enters a new
 * battle, or is read from an event, holds that as a plan its player may use, on the units alone. Never applied to a log that already
 * holds the list, whose units it would move.
 */
export function withInertPlan<T extends Pick<Roster, 'built'>>(roster: T): T {
  const { built } = roster
  if (!built) return roster
  return {
    ...roster,
    built: { ...built, units: inertUnits(built.units), ...(built.picks ? { picks: picksWithoutPlan(built.picks) } : {}) },
  }
}

/** A sealed list with its entry's plan in place of the one it was sealed with, which null keeps. */
export function withEntryPlan<T extends Pick<Roster, 'built'>>(roster: T, plan: EntryPlan | null): T {
  const inert = withInertPlan(roster)
  if (!plan || !inert.built) return inert
  const units = unitsWithoutPlan(inert.built.units).map((unit) => (plan[unit.key] ? { ...unit, plannedStart: plan[unit.key] } : unit))
  return { ...inert, built: { ...inert.built, units } }
}

/** A pick starts in one place, and a character where the unit it joined does. */
function settledStart<T extends PlannedPick>(pick: T): T {
  if (pick.startsIn === undefined || (pick.embarkedIn === undefined && pick.attachedTo === undefined)) return pick
  const { startsIn: _reserves, ...rest } = pick
  return rest as T
}

/** The picks a save stores, as JSON. */
export const picksWithOneStart = (picks: string) =>
  picks.includes('"startsIn"') ? JSON.stringify((JSON.parse(picks) as PlannedPick[]).map(settledStart)) : picks

/**
 * For a save from an app that can't read `startsIn`, or a page opened on a copy one left: each pick keeps its stored one, unless the save
 * embarked or attached the unit, which that app can do.
 */
export const picksKeepingStarts = (picks: string, stored: string, listCatalogueId: string) =>
  stored.includes('"startsIn"')
    ? withStoredCopies<PlannedPick & { entryId: string }>(picks, stored, listCatalogueId, (sent, own) =>
        own?.startsIn && sent.startsIn === undefined ? { ...sent, startsIn: own.startsIn } : sent,
      )
    : picks
