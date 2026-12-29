import type { QueryClient } from '@tanstack/react-query'
import { deploymentsQuery, type groupsQuery, publicBattlesQuery, standingsQuery } from '../../queries'
import { isOffline } from '../../offline/reads'
import { byLatestGame, HOME_GROUPS_SHOWN } from '../../../core/group'
import type { QueryData } from '../../queries'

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

/** A visitor's front page. */
export async function loadHome(queryClient: QueryClient) {
  await Promise.all([
    ifSaved(queryClient.infiniteQuery({ ...publicBattlesQuery(), staleTime: 'static' })),
    // Battle rows name their battlefield from it; without it the rows can only add it after hydration.
    queryClient.query({ ...deploymentsQuery(), staleTime: 'static' }).catch(() => null),
    queryClient.query({ ...standingsQuery(), staleTime: 'static' }),
  ])
}
