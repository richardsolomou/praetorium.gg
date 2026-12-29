import { useQuery } from '@tanstack/react-query'
import type { QueryData } from '../../queries'
import {
  friendshipsQuery,
  groupsQuery,
  homeGroupsQuery,
  type noticesQuery,
  savedRosterChangedIdsQuery,
  sealedEventsQuery,
} from '../../queries'
import { homeMemberships, summarisedGroups } from '../home/homeRouteData'
import type { eventFullName, eventLink } from '../sealedEvents/sealedEvent'

export type RosterDue = Parameters<typeof eventFullName>[0] & Parameters<typeof eventLink>[0]

export type LeagueGameDue = {
  groupToken: string
  groupName: string
  round: number
  opponent: string
  deadline: number | null
  overdue: boolean
}

export type Due = { game: LeagueGameDue; event?: undefined } | { event: RosterDue; game?: undefined }

export type Outstanding = {
  due: readonly Due[]
  /** Who asked to be the player's friend. */
  friendRequests: readonly { id: string; name: string }[]
  /** Lists a data update changed, less the ones the player cleared. */
  changedRosters: number
}

/** Most pressing first: group games past their deadline, lists an event needs, then group games still to play. */
export function dueNow(leagueGames: readonly LeagueGameDue[], rostersDue: readonly RosterDue[]): Due[] {
  const games = (overdue: boolean) => leagueGames.filter((game) => game.overdue === overdue).map((game) => ({ game }))
  return [...games(true), ...rostersDue.map((event) => ({ event })), ...games(false)]
}

/** Everything waiting on the player, read from what it waits for, so doing it is the only thing that clears it. */
export function useOutstanding(enabled: boolean) {
  const { data: sealedEvents } = useQuery({ ...sealedEventsQuery(), enabled })
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled })
  const { data: allGroups } = useQuery({ ...groupsQuery(), enabled })
  const { data: changedRosters = [] } = useQuery({ ...savedRosterChangedIdsQuery(), enabled })
  const memberships = homeMemberships(allGroups ?? [])
  const summarised = summarisedGroups(memberships)
  const { data: summaries } = useQuery({ ...homeGroupsQuery(summarised), enabled: enabled && summarised.length > 0 })
  // An accepted entry with no list in it, before the reveal that would seal the event without it.
  const rostersDue = (sealedEvents ?? []).filter(
    (sealedEvent) => sealedEvent.ownEntry?.status === 'accepted' && !sealedEvent.ownEntry.submitted && !sealedEvent.revealedAt,
  )
  const summaryOf = new Map(summaries?.map((summary) => [summary.token, summary]))
  const leagueGames = memberships.flatMap(({ token, name }): LeagueGameDue[] => {
    const fixture = summaryOf.get(token)?.fixture
    return fixture ? [{ groupToken: token, groupName: name, ...fixture }] : []
  })
  const outstanding: Outstanding = {
    due: dueNow(leagueGames, rostersDue),
    friendRequests: friendships?.incoming ?? [],
    changedRosters: changedRosters.length,
  }
  // Until every read behind `due` is in, an empty list may only mean that nothing has loaded.
  return { outstanding, rostersDue, leagueGames, dueRead: Boolean(sealedEvents && allGroups) && (!summarised.length || Boolean(summaries)) }
}

/** What the bell counts: a game not yet due can wait for weeks, and a number that never clears stops being read. */
export const pressing = ({ due, friendRequests }: Outstanding) =>
  due.filter(({ game }) => !game || game.overdue).length + (friendRequests.length ? 1 : 0)

type Notice = Pick<QueryData<typeof noticesQuery>[number], 'kind' | 'path'>

const GAME_KINDS = new Set(['group-league-round', 'group-league-deadline-reminder'])
const SEAL_KINDS = new Set(['sealed-event-roster-reminder', 'sealed-event-roster-unsealed'])

const noticePath = (notice: Notice) => new URL(notice.path, 'https://praetorium.gg').pathname

export const aboutGame = (game: LeagueGameDue) => (notice: Notice) =>
  GAME_KINDS.has(notice.kind) && noticePath(notice) === `/groups/${encodeURIComponent(game.groupToken)}`
export const aboutSealing = (event: RosterDue) => (notice: Notice) =>
  SEAL_KINDS.has(notice.kind) && noticePath(notice) === `/tournaments/${encodeURIComponent(event.token)}`
export const aboutFriends = (notice: Notice) => notice.kind === 'friend-requested'
export const aboutLists = (notice: Notice) => notice.kind === 'roster-points-changed'

/** Whether a notice only announces something still listed as to do, which then stands for both. */
export const toldAsToDo = ({ due, friendRequests, changedRosters }: Outstanding, notice: Notice) =>
  (friendRequests.length > 0 && aboutFriends(notice)) ||
  (changedRosters > 0 && aboutLists(notice)) ||
  due.some(({ game, event }) => (game ? aboutGame(game) : aboutSealing(event))(notice))
