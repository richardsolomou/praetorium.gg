import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'
import { isPracticeSeat } from '../../../core/newBattle'
import type { OnboardingProgress } from '../../../core/onboarding'
import { setNativeHomeWidget } from '../../nativeBridge'
import {
  battlesFrom,
  battlesQuery,
  friendshipsQuery,
  groupsQuery,
  homeGroupsQuery,
  homeRostersQuery,
  onboardingQuery,
  playerProfileQuery,
  playerRankingsQuery,
  savedRosterChangedIdsQuery,
  sealedEventsQuery,
} from '../../queries'
import { ABANDONED_AFTER, underWay, type Battle } from '../battles/battle'
import { HomeBand } from './HomeBand'
import { dueNow, HomeNeedsYou, type LeagueGameDue, type RosterDue } from './HomeNeedsYou'
import { HomeRecord, type HomeRecordData, type RatingTrend } from './HomeRecord'
import { homeMemberships, summarisedGroups } from './homeRouteData'
import { homeWidget } from './homeWidget'

export type PlayerOverview = {
  me: { id: string }
  mine: readonly Battle[]
  /** Absent while it is unread, such as offline on a device that never saved it. */
  rosterCount?: number
  rostersDue: readonly RosterDue[]
  friendRequests: number
  /** Lists a data update changed, less the ones the player cleared. */
  changedRosters: number
  /** Absent until it has been folded, which happens after the page is drawn; null when it could not be. */
  record?: HomeRecordData | null
  /** Group games that nobody has started yet. */
  leagueGames: readonly LeagueGameDue[]
  onboarding?: OnboardingProgress
}

/** The game the band leads with: one being played over one still being set up, whichever was touched last. */
export function leadingBattle(mine: readonly Battle[], since: number) {
  const going = mine.filter((battle) => underWay(battle, since))
  return going.find((battle) => battle.status === 'playing') ?? going[0]
}

export function usePlayerOverview(me: { id: string } | null | undefined) {
  const signedIn = Boolean(me)
  const { data: feed } = useInfiniteQuery({ ...battlesQuery(), enabled: signedIn })
  const { data: homeRosters } = useQuery({ ...homeRostersQuery(), enabled: signedIn })
  const { data: sealedEvents = [] } = useQuery({ ...sealedEventsQuery(), enabled: signedIn })
  const { data: friendships } = useQuery({ ...friendshipsQuery(), enabled: signedIn })
  const { data: allGroups = [] } = useQuery({ ...groupsQuery(), enabled: signedIn })
  const { data: onboarding } = useQuery({ ...onboardingQuery(), enabled: signedIn })
  const profile = useQuery({ ...playerProfileQuery(me?.id ?? ''), enabled: signedIn, staleTime: 60_000 })
  const rankings = useQuery({ ...playerRankingsQuery(me?.id ?? ''), enabled: signedIn })
  const { data: changedRosters = [] } = useQuery({ ...savedRosterChangedIdsQuery(), enabled: Boolean(homeRosters?.count) })
  const memberships = homeMemberships(allGroups)
  const summarised = summarisedGroups(memberships)
  const { data: summaries } = useQuery({ ...homeGroupsQuery(summarised), enabled: summarised.length > 0 })
  const [now] = useState(() => Date.now())
  const mine = battlesFrom(feed)
  // An accepted entry with no list in it, before the reveal that would seal the event without it.
  const rostersDue = sealedEvents.filter(
    (sealedEvent) => sealedEvent.ownEntry?.status === 'accepted' && !sealedEvent.ownEntry.submitted && !sealedEvent.revealedAt,
  )
  const summaryOf = new Map(summaries?.map((summary) => [summary.token, summary]))
  const leagueGames = memberships.flatMap(({ token, name }): LeagueGameDue[] => {
    const fixture = summaryOf.get(token)?.fixture
    return fixture ? [{ groupToken: token, groupName: name, ...fixture }] : []
  })
  // The widget waits for every list it draws from, so it never shows a partial picture as everything there is.
  const widget =
    me === null
      ? null
      : me && feed && (!summarised.length || summaries)
        ? JSON.stringify(
            homeWidget(me.id, { games: mine.filter((battle) => underWay(battle, now - ABANDONED_AFTER)), leagueGames, rostersDue }, now),
          )
        : undefined
  useEffect(() => {
    if (widget !== undefined) setNativeHomeWidget(widget === null ? null : JSON.parse(widget))
  }, [widget])
  if (!me) return null
  const overview: PlayerOverview = {
    me,
    mine,
    rosterCount: homeRosters?.count,
    rostersDue,
    friendRequests: friendships?.incoming.length ?? 0,
    changedRosters: changedRosters.length,
    record: profile.isError
      ? null
      : profile.data && !rankings.isPending
        ? { record: profile.data.record, rank: rankings.data?.overall ?? null }
        : undefined,
    leagueGames,
    onboarding,
  }
  return { overview, inGroup: memberships.length > 0, since: now - ABANDONED_AFTER }
}

export function OverviewBand({
  overview: { me, mine, rostersDue, leagueGames, record, onboarding },
  since,
  newBattle,
}: {
  overview: PlayerOverview
  since: number
  newBattle: { primary: ReactNode; secondary: ReactNode }
}) {
  const finished = mine.filter((battle) => battle.status === 'finished' && !battle.playerDetails?.some(isPracticeSeat))
  const battled = onboarding?.completedTasks.includes('battle') ?? false
  return (
    <HomeBand
      battle={leadingBattle(mine, since)}
      due={dueNow(leagueGames, rostersDue)[0]}
      last={finished[0]}
      started={battled || mine.length > 0}
      viewerId={me.id}
      newBattle={newBattle}
      // A player who only builds lists has no record to show, and a strip of dashes would say they are losing.
      record={battled && record !== null ? <HomeRecord userId={me.id} data={record} rating={ratingTrend(finished, me.id)} /> : null}
    />
  )
}

/** What waits on the player, past the one thing the band leads with; null when nothing does. */
export function overviewNeeds({ mine, rostersDue, leagueGames, friendRequests, changedRosters }: PlayerOverview, since: number) {
  const due = dueNow(leagueGames, rostersDue).slice(leadingBattle(mine, since) ? 0 : 1)
  return due.length || friendRequests || changedRosters ? (
    <HomeNeedsYou due={due} friendRequests={friendRequests} changedRosters={changedRosters} />
  ) : null
}

/** How many rated games the rating trend sums, so it says which way the player is going now rather than overall. */
const RATING_TREND_GAMES = 10

function ratingTrend(finished: readonly Battle[], playerId: string): RatingTrend {
  const changes = finished.flatMap((battle) => battle.ratingChanges?.[playerId] ?? []).slice(0, RATING_TREND_GAMES)
  return changes.length ? { change: changes.reduce((total, change) => total + change, 0), games: changes.length } : null
}
