import type { QueryClient } from '@tanstack/react-query'
import { playerProfile, playerRankings, savedRosterChangedIds } from '../../functions'
import {
  battlesFrom,
  battlesQuery,
  deploymentsQuery,
  friendshipsQuery,
  groupsQuery,
  homeGroupsQuery,
  homeRostersQuery,
  sealedEventsQuery,
  onboardingQuery,
  playerProfileQuery,
  playerRankingsQuery,
  publicBattlesQuery,
  savedRosterChangedIdsQuery,
  standingsQuery,
} from '../../queries'
import { isOffline } from '../../offline/reads'
import { warnIfSlow } from '../shell/slowLoader'
import { byLatestGame, HOME_GROUPS_SHOWN } from '../../../core/group'
import type { QueryData } from '../../queries'

type GroupRow = QueryData<typeof groupsQuery>[number]

/** Most recently played first. */
export function homeMemberships(groups: readonly GroupRow[]) {
  return groups.filter(({ ownMember }) => ownMember?.status === 'accepted').toSorted(byLatestGame)
}

/** The loader and the page must name these alike to share the read. */
export function summarisedGroups(memberships: readonly GroupRow[]) {
  return memberships.slice(0, HOME_GROUPS_SHOWN).map(({ token }) => token)
}

/** Offline, leaves out what this device never saved. The player's own battles never go through it, since the page would say they have none. */
const ifSaved = <T>(work: Promise<T>) =>
  work.catch((error: unknown) => {
    if (isOffline()) return null
    throw error
  })

/** How long the loader waits, from its start, for the record and the changed lists before leaving them to the client. */
const RECORD_BUDGET_MS = 300

/** A visitor's front page. */
export async function loadHome(queryClient: QueryClient) {
  await Promise.all([
    ifSaved(queryClient.infiniteQuery({ ...publicBattlesQuery(), staleTime: 'static' })),
    // Battle rows name their battlefield from it; without it the rows can only add it after hydration.
    queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
    queryClient.query({ ...standingsQuery(), staleTime: 'static' }),
  ])
}

/** What leads a player's Battles page, whichever of its tabs is open. */
export async function loadPlayerOverview(queryClient: QueryClient, playerId: string) {
  const startedAt = performance.now()
  const durations: Record<string, number> = {}
  const timed = async <T>(name: string, work: Promise<T>) => {
    const started = performance.now()
    try {
      return await work
    } finally {
      durations[name] = Math.round(performance.now() - started)
    }
  }
  // Each joins the first frame only within a budget: left pending in the cache, it would hold the streamed page, and its
  // hydration, open until it settled.
  const budgeted: Promise<(() => void) | undefined>[] = []
  const withinBudget = <T>(work: Promise<T>, fill: (value: T) => void) =>
    budgeted.push(
      work.then(
        (value) => () => fill(value),
        () => undefined,
      ),
    )
  // A return to the page within the app shows what it already holds at once, and the page refreshes it in place.
  const held = (queryKey: readonly unknown[]) => queryClient.getQueryData(queryKey) !== undefined
  if (!held(playerProfileQuery(playerId).queryKey) || !held(playerRankingsQuery(playerId).queryKey))
    withinBudget(
      Promise.all([playerProfile({ data: { userId: playerId } }), playerRankings({ data: { userId: playerId } })]),
      ([profile, rankings]) => {
        queryClient.setQueryData(playerProfileQuery(playerId).queryKey, profile)
        queryClient.setQueryData(playerRankingsQuery(playerId).queryKey, rankings)
      },
    )
  await Promise.all([
    timed('myBattles', queryClient.infiniteQuery({ ...battlesQuery(), staleTime: 'static' })).then((mine) =>
      // They stand in for the games of a player who has none.
      battlesFrom(mine).length
        ? null
        : timed('publicBattles', ifSaved(queryClient.infiniteQuery({ ...publicBattlesQuery(), staleTime: 'static' }))),
    ),
    timed('homeRosters', ifSaved(queryClient.query({ ...homeRostersQuery(), staleTime: 'static' }))).then((home) => {
      if (!home?.count || held(savedRosterChangedIdsQuery().queryKey)) return
      withinBudget(savedRosterChangedIds(), (ids) => queryClient.setQueryData(savedRosterChangedIdsQuery().queryKey, ids))
    }),
    timed('sealedEvents', ifSaved(queryClient.query({ ...sealedEventsQuery(), staleTime: 'static' }))),
    timed('friendships', ifSaved(queryClient.query({ ...friendshipsQuery(), staleTime: 'static' }))),
    timed('groups', ifSaved(queryClient.query({ ...groupsQuery(), staleTime: 'static' }))).then((groups) => {
      const tokens = summarisedGroups(homeMemberships(groups ?? []))
      // Only the fixtures due come from it, so a failure leaves them to the client rather than failing the page.
      return tokens.length
        ? timed(
            'homeGroups',
            queryClient.query({ ...homeGroupsQuery(tokens), staleTime: 'static' }).catch(() => null),
          )
        : null
    }),
    timed(
      'onboarding',
      queryClient.query({ ...onboardingQuery(), staleTime: 'static' }).catch(() => null),
    ),
  ])
  const late = new Promise<void>((resolve) => setTimeout(resolve, startedAt + RECORD_BUDGET_MS - performance.now()))
  await Promise.all(budgeted.map((work) => Promise.race([work, late]).then((fill) => fill?.())))
  warnIfSlow('slow_home_loader', startedAt, { queries_ms: durations })
}
