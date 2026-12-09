import type { Battle } from '../battles/battle'
import { countLabel } from '../../text'
import { eventFullName } from '../sealedEvents/sealedEvent'
import type { HomeTournament } from './HomeGroups'
import type { LeagueGameDue, RosterDue } from './HomeInProgress'

/** One thing waiting on the player, as the greeting names it; `urgent` is past or close to a deadline. */
export type HomeStatusPart = { text: string; urgent: boolean }

/** How many things the line under the greeting names; In progress below lists every one. */
const PARTS_SHOWN = 2

/**
 * What is waiting on the player, most pressing first, in a few words each: league games past their deadline,
 * lists an event still needs, games under way, the next league game, then the next tournament day.
 */
export function homeStatus(
  {
    games,
    leagueGames,
    rostersDue,
    tournaments,
  }: {
    games: readonly Battle[]
    leagueGames: readonly LeagueGameDue[]
    rostersDue: readonly RosterDue[]
    tournaments: readonly HomeTournament[]
  },
  date: (at: number) => string,
): HomeStatusPart[] {
  const overdue = leagueGames.filter((game) => game.overdue)
  // League games arrive in their groups' activity order, so the nearest deadline is found here; undated ones come last.
  const next = leagueGames
    .filter((game) => !game.overdue)
    .toSorted((one, other) => (one.deadline ?? Number.POSITIVE_INFINITY) - (other.deadline ?? Number.POSITIVE_INFINITY))[0]
  const tournament = tournaments
    .filter((entry): entry is HomeTournament & { playsAt: number } => entry.playsAt !== null)
    .toSorted((one, other) => one.playsAt - other.playsAt)[0]
  const parts: HomeStatusPart[] = [
    ...overdue.map((game) => ({ text: `League game against ${game.opponent} overdue`, urgent: true })),
    ...rostersDue.map((event) => ({ text: `${eventFullName(event)} needs your roster`, urgent: true })),
    ...(games.length ? [{ text: `${countLabel(games.length, 'game')} under way`, urgent: false }] : []),
    ...(next
      ? [
          {
            text: `League game against ${next.opponent}${next.deadline === null ? ' to play' : ` due ${date(next.deadline)}`}`,
            urgent: false,
          },
        ]
      : []),
    ...(tournament ? [{ text: `${tournament.name} on ${date(tournament.playsAt)}`, urgent: false }] : []),
  ]
  return parts.slice(0, PARTS_SHOWN)
}
