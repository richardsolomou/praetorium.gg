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
 * as the battle froze it, so such an answer goes stale at once and is read again once the device reconnects. A server
 * answer from the live catalogue while the battle's freeze of the army is still to come is `provisional`: it goes stale at
 * once too, and is read again every half minute until the freeze lands.
 */
const battleFallbacks = new Set<string>()
const provisionalReads = new Set<string>()
const isProvisional = (answer: unknown) =>
  (Array.isArray(answer) ? answer : [answer]).some(
    (combatant) => typeof combatant === 'object' && combatant !== null && 'provisional' in combatant && combatant.provisional === true,
  )
const settled = <T>(queryKey: QueryKey, { answer, fallback }: { answer: T; fallback: boolean }) => {
  const hash = hashKey(queryKey)
  if (fallback) battleFallbacks.add(hash)
  else battleFallbacks.delete(hash)
  if (!fallback && isProvisional(answer)) provisionalReads.add(hash)
  else provisionalReads.delete(hash)
  return answer
}
const combatantStaleTime = (query: { queryHash: string }) =>
  battleFallbacks.has(query.queryHash) || provisionalReads.has(query.queryHash) ? 0 : Infinity
const PROVISIONAL_REFETCH_MS = 30_000
const combatantRefetchInterval = (query: { queryHash: string }) => (provisionalReads.has(query.queryHash) ? PROVISIONAL_REFETCH_MS : false)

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
    refetchInterval: combatantRefetchInterval,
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
    refetchInterval: combatantRefetchInterval,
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
