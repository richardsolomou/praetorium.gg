import { hashKey, queryOptions, type QueryKey } from '@tanstack/react-query'
import type { RosterPick } from '../../core/roster'
import { combatantDatasheetRead, combatantDatasheetsRead, combatLoadouts, combatUnits, recentMatchups } from '../functions'
import { SSR_STALE_TIME } from './shared'
import { type Fielded, fieldedRequest } from './rosters'
import { combatUnitsKey, recentMatchupsKey } from './queryKeys'

export const combatUnitsQuery = () => queryOptions({ queryKey: combatUnitsKey(), queryFn: () => combatUnits(), staleTime: Infinity })

export const recentMatchupsQuery = () =>
  queryOptions({ queryKey: recentMatchupsKey(), queryFn: () => recentMatchups(), staleTime: SSR_STALE_TIME })

/**
 * The combatant reads a device answered for a battle's army while the server could not, by query: the server answers it
 * as the battle froze it, so such an answer goes stale at once and is read again once the device reconnects.
 */
const battleFallbacks = new Set<string>()
const settled = <T>(queryKey: QueryKey, { answer, fallback }: { answer: T; fallback: boolean }) => {
  if (fallback) battleFallbacks.add(hashKey(queryKey))
  else battleFallbacks.delete(hashKey(queryKey))
  return answer
}
const combatantStaleTime = (query: { queryHash: string }) => (battleFallbacks.has(query.queryHash) ? 0 : Infinity)

export const combatantDatasheetQuery = (
  catalogueId: string,
  entryId: string,
  detachmentIds: readonly string[],
  picks: readonly RosterPick[],
  pickIndex: number,
  inactivePicks: readonly number[] = [],
  fielded: Fielded = false,
  battle?: { token: string; playerId: string; rosterSeq: number },
) =>
  queryOptions({
    queryKey: ['combatant-datasheet', catalogueId, entryId, detachmentIds, picks, pickIndex, inactivePicks, fielded, battle ?? null],
    queryFn: async ({ signal, queryKey }) =>
      settled(
        queryKey,
        await combatantDatasheetRead({
          signal,
          data: {
            catalogueId,
            entryId,
            detachmentIds: [...detachmentIds],
            picks: [...picks],
            pickIndex,
            inactivePicks: [...inactivePicks],
            ...fieldedRequest(fielded),
            ...(battle ? { battle } : {}),
          },
        }),
      ),
    enabled: Boolean(catalogueId && entryId),
    staleTime: combatantStaleTime,
    // The app's queries run whatever the connection (`networkMode: 'always'`), which leaves this off unless it is set.
    refetchOnReconnect: true,
  })

/** Several units of one list, read in a single request; `pickIndices` order the answer. */
export const combatantDatasheetsQuery = (data: Parameters<typeof combatantDatasheetsRead>[0]['data']) =>
  queryOptions({
    queryKey: ['combatant-datasheets', data],
    queryFn: async ({ signal, queryKey }) => settled(queryKey, await combatantDatasheetsRead({ signal, data })),
    enabled: data.pickIndices.length > 0,
    staleTime: combatantStaleTime,
    refetchOnReconnect: true,
  })

export const combatLoadoutsQuery = ({
  catalogueId,
  detachmentIds,
  picks,
  pickIndex,
}: {
  catalogueId: string
  detachmentIds: readonly string[]
  picks: readonly RosterPick[]
  pickIndex: number
}) =>
  queryOptions({
    queryKey: ['combat-loadouts', catalogueId, detachmentIds, picks, pickIndex],
    queryFn: ({ signal }) =>
      combatLoadouts({ data: { catalogueId, detachmentIds: [...detachmentIds], picks: [...picks], pickIndex }, signal }),
    enabled: Boolean(catalogueId && picks[pickIndex]),
    staleTime: Infinity,
  })
