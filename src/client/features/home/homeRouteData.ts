import type { QueryClient } from '@tanstack/react-query'
import { playerProfile, playerRankings, savedRosterChangedIds } from '../../functions'
import {
  battlesQuery,
  deploymentsQuery,
  factionIndexQuery,
  friendshipsQuery,
  groupsQuery,
  homeGroupsQuery,
  homeRostersQuery,
  meQuery,
  playerProfileQuery,
  playerRankingsQuery,
  publicBattlesQuery,
  savedRosterChangedIdsQuery,
  sealedEventsQuery,
  standingsQuery,
  type QueryData,
} from '../../queries'
import { isOffline } from '../../offline/reads'
import { byLatestGame, HOME_GROUPS_SHOWN } from '../../../core/group'
import { warnIfSlow } from '../shell/slowLoader'

type GroupRow = QueryData<typeof groupsQuery>[number]

/** Most recently played first. */
export function homeMemberships(groups: readonly GroupRow[]) {
  return groups.filter(({ ownMember }) => ownMember?.status === 'accepted').toSorted(byLatestGame)
}

/** The groups whose games due are read, those played last. */
export function summarisedGroups(memberships: readonly GroupRow[]) {
  return memberships.slice(0, HOME_GROUPS_SHOWN).map(({ token }) => token)
}

/** Offline, leaves out what this device never saved. */
const ifSaved = <T>(work: Promise<T>) =>
  work.catch((error: unknown) => {
    if (isOffline()) return null
    throw error
  })

/** How long the loader waits, from its start, for the record and the changed rosters before leaving them to the browser. */
const RECORD_BUDGET_MS = 300

export async function loadHome(queryClient: QueryClient) {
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
  const [me] = await Promise.all([
    timed('me', queryClient.query({ ...meQuery(), staleTime: 'static' })),
    // Battle rows name their battlefield from it; without it the rows can only add it after hydration.
    queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
  ])
  await (me ? loadPlayer(queryClient, me.id, startedAt, timed) : loadVisitor(queryClient, timed))
  warnIfSlow('slow_home_loader', startedAt, { queries_ms: durations })
  return { now: Date.now() }
}

type Timed = <T>(name: string, work: Promise<T>) => Promise<T>

async function loadVisitor(queryClient: QueryClient, timed: Timed) {
  await Promise.all([
    timed('publicBattles', ifSaved(queryClient.infiniteQuery({ ...publicBattlesQuery(), staleTime: 'static' }))),
    timed('standings', queryClient.query({ ...standingsQuery(), staleTime: 'static' })),
  ])
}

async function loadPlayer(queryClient: QueryClient, userId: string, startedAt: number, timed: Timed) {
  // Each joins the first frame only within a budget, and is cached only once it has arrived: left pending there, it would
  // hold the streamed page, and its hydration, open until it settled.
  const late = new Promise<null>((resolve) => setTimeout(resolve, startedAt + RECORD_BUDGET_MS - performance.now(), null))
  const withinBudget = async <T>(queryKey: readonly unknown[], read: () => Promise<T>) => {
    if (queryClient.getQueryData(queryKey) !== undefined) return
    const answer = await Promise.race([
      read().then(
        (value) => ({ value }),
        () => null,
      ),
      late,
    ])
    if (answer) queryClient.setQueryData(queryKey, answer.value)
  }
  await Promise.all([
    withinBudget(playerProfileQuery(userId).queryKey, () => playerProfile({ data: { userId } })),
    withinBudget(playerRankingsQuery(userId).queryKey, () => playerRankings({ data: { userId } })),
    withinBudget(savedRosterChangedIdsQuery().queryKey, () => savedRosterChangedIds()),
    timed('battles', queryClient.infiniteQuery({ ...battlesQuery(), staleTime: 'static' })),
    // The rest fill sections of their own, so one that fails is left to the browser rather than failing the page.
    timed('rosters', queryClient.query({ ...homeRostersQuery(), staleTime: 'static' }))
      .then((lists) => {
        if (lists.count) return null
        // A player whose only roster is still on its way from their device would read that they have none.
        if (import.meta.env.SSR) queryClient.removeQueries({ queryKey: homeRostersQuery().queryKey, exact: true })
        // Only a player with no roster is shown the factions.
        return queryClient.query({ ...factionIndexQuery(), staleTime: 'static' })
      })
      .catch(() => null),
    timed('sealedEvents', queryClient.query({ ...sealedEventsQuery(), staleTime: 'static' })).catch(() => null),
    timed('friendships', queryClient.query({ ...friendshipsQuery(), staleTime: 'static' })).catch(() => null),
    timed('groups', queryClient.query({ ...groupsQuery(), staleTime: 'static' }))
      .then((groups) => {
        const tokens = summarisedGroups(homeMemberships(groups))
        return tokens.length ? queryClient.query({ ...homeGroupsQuery(tokens), staleTime: 'static' }) : null
      })
      .catch(() => null),
  ])
}
