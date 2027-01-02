import type { PlayerId, Roster, SubmittedUnit } from './battle'
import { withStoredCopies } from './customUnits'
import { isPracticeSeat } from './newBattle'

export const RESERVE_STARTS = ['strategic-reserves', 'deep-strike'] as const
export type ReserveStart = (typeof RESERVE_STARTS)[number]
/** As a readable list writes and reads them. */
export const RESERVE_START_NAMES: Record<ReserveStart, string> = {
  'strategic-reserves': 'Strategic Reserves',
  'deep-strike': 'Deep Strike',
}

/**
 * `redeploys` marks a unit deployed on the battlefield that a rule redeploys into Strategic Reserves once both armies are down, which
 * leaves its points out of the reserve limit. A reader from before it strips it and sees a unit that starts in Strategic Reserves.
 */
export type PlannedReserve = { startsIn?: ReserveStart; redeploys?: true }
export const plansRedeploy = ({ startsIn, redeploys }: PlannedReserve) => redeploys === true && startsIn === 'strategic-reserves'

/** Where a player plans to start a unit; a unit without one starts on the battlefield. */
export type PlannedStart =
  | { formation: 'embarked'; transportKey: string; redeploys?: undefined }
  | { formation: ReserveStart; transportKey?: undefined; redeploys?: true }

/**
 * A sealed list's plan as its player left it after the reveal, by its frozen units' keys. It replaces the whole plan the list was sealed
 * with, so an empty one starts everybody on the battlefield.
 */
export type EntryPlan = Record<string, PlannedStart>

/**
 * Who reads and uses the plan of an army `by` fielded: the player it is for or, at a place nobody plays, the seated player who brought
 * their own roster there. A borrowed roster's plan stays its owner's, and a guest's place its guest's, who may still claim it. A
 * referee's commands are logged as the opener's, so in a refereed battle the log can't say who brought a roster and the place alone counts.
 */
export function planReader(
  table: { refereeId: PlayerId | null; players: readonly { id: PlayerId; automated: boolean }[] },
  seatId: PlayerId,
  by: PlayerId,
  roster: Pick<Roster, 'lentBy'>,
): PlayerId {
  const seat = table.players.find((player) => player.id === seatId)
  const brought =
    seat !== undefined &&
    isPracticeSeat(seat) &&
    roster.lentBy === undefined &&
    table.refereeId === null &&
    table.players.some((player) => player.id === by)
  return brought ? by : seatId
}

type PlannedPick = PlannedReserve & { embarkedIn?: number; attachedTo?: number }

/**
 * The one authority that keeps a starting plan from everybody but its player: every read by somebody else goes through it, before
 * anything is derived from the list, as does an export that isn't told to show the plan.
 */
export function picksWithoutPlan<T extends PlannedPick>(picks: readonly T[]): T[] {
  return picks.map((pick) => {
    if (pick.embarkedIn === undefined && pick.startsIn === undefined && pick.redeploys === undefined) return pick
    const { embarkedIn: _transport, startsIn: _reserves, redeploys: _redeploys, ...rest } = pick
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
  const { startsIn: _reserves, redeploys: _redeploys, ...rest } = pick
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
        own?.startsIn && sent.startsIn === undefined
          ? { ...sent, startsIn: own.startsIn, ...(own.redeploys ? { redeploys: true } : {}) }
          : sent,
      )
    : picks
