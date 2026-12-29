import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'
import { isPracticeSeat } from '../../../core/newBattle'
import type { OnboardingProgress } from '../../../core/onboarding'
import { setNativeHomeWidget } from '../../nativeBridge'
import { battlesFrom, battlesQuery, homeRostersQuery, onboardingQuery, playerProfileQuery, playerRankingsQuery } from '../../queries'
import { ABANDONED_AFTER, underWay, type Battle } from '../battles/battle'
import { dueNow, type LeagueGameDue, type RosterDue, useOutstanding } from '../notifications/outstanding'
import { HomeBand } from './HomeBand'
import { HomeRecord, type HomeRecordData, type RatingTrend } from './HomeRecord'
import { homeWidget } from './homeWidget'

export type PlayerOverview = {
  me: { id: string }
  mine: readonly Battle[]
  /** Absent while it is unread, such as offline on a device that never saved it. */
  rosterCount?: number
  rostersDue: readonly RosterDue[]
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

/**
 * Keeps the phone's home screen widget to what the player's first pages show. It waits for every list it draws from, so it
 * never shows a partial picture as everything there is.
 */
export function usePublishedWidget(
  me: { id: string } | null | undefined,
  mine: readonly Battle[] | undefined,
  { rostersDue, leagueGames, gamesRead }: Pick<ReturnType<typeof useOutstanding>, 'rostersDue' | 'leagueGames' | 'gamesRead'>,
) {
  const [now] = useState(() => Date.now())
  const widget =
    me === null
      ? null
      : me && mine && gamesRead
        ? JSON.stringify(
            homeWidget(
              me.id,
              {
                games: mine.filter((battle) => underWay(battle, now - ABANDONED_AFTER)),
                leagueGames: [...leagueGames],
                rostersDue: [...rostersDue],
              },
              now,
            ),
          )
        : undefined
  useEffect(() => {
    if (widget !== undefined) setNativeHomeWidget(widget === null ? null : JSON.parse(widget))
  }, [widget])
}

export function usePlayerOverview(me: { id: string } | null | undefined) {
  const signedIn = Boolean(me)
  const { data: feed } = useInfiniteQuery({ ...battlesQuery(), enabled: signedIn })
  const { data: homeRosters } = useQuery({ ...homeRostersQuery(), enabled: signedIn })
  const { rostersDue, leagueGames, gamesRead } = useOutstanding(signedIn)
  const { data: onboarding } = useQuery({ ...onboardingQuery(), enabled: signedIn })
  const profile = useQuery({ ...playerProfileQuery(me?.id ?? ''), enabled: signedIn, staleTime: 60_000 })
  const rankings = useQuery({ ...playerRankingsQuery(me?.id ?? ''), enabled: signedIn })
  const [now] = useState(() => Date.now())
  const mine = battlesFrom(feed)
  usePublishedWidget(me, feed ? mine : undefined, { rostersDue, leagueGames, gamesRead })
  if (!me) return null
  const overview: PlayerOverview = {
    me,
    mine,
    rosterCount: homeRosters?.count,
    rostersDue,
    record: profile.isError
      ? null
      : profile.data && !rankings.isPending
        ? { record: profile.data.record, rank: rankings.data?.overall ?? null }
        : undefined,
    leagueGames,
    onboarding,
  }
  return { overview, since: now - ABANDONED_AFTER }
}

export function OverviewBand({
  overview: { me, mine, rosterCount, rostersDue, leagueGames, record, onboarding },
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
      hasRoster={rosterCount !== 0}
      viewerId={me.id}
      newBattle={newBattle}
      // A player who only builds lists has no record to show, and a strip of dashes would say they are losing.
      record={battled && record !== null ? <HomeRecord userId={me.id} data={record} rating={ratingTrend(finished, me.id)} /> : null}
    />
  )
}

/** How many rated games the rating trend sums, so it says which way the player is going now rather than overall. */
const RATING_TREND_GAMES = 10

function ratingTrend(finished: readonly Battle[], playerId: string): RatingTrend {
  const changes = finished.flatMap((battle) => battle.ratingChanges?.[playerId] ?? []).slice(0, RATING_TREND_GAMES)
  return changes.length ? { change: changes.reduce((total, change) => total + change, 0), games: changes.length } : null
}
